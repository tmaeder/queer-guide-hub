# Event-driven wave 1: cut idle and failing scheduled work

Everything below was measured on prod 2026-12-23 (last 24 h) with read-only SQL, unless marked **unverified**.

## 1. Summary

- **Jobs/day removed: about 9,900 of 22,483 runtime jobs (44%)**, plus 1,360 pg_cron runs/day.
  - Email ticks: 6,561 → ~300.
  - `entity_location_completion`: 2,302 → ~50.
  - i18n: about 1,000 fewer jobs (the failing and empty ones).
- **Latency:** unchanged. Every guarded path still runs each minute; the guard only decides whether to enqueue. Worst case stays the 60 s cron plus the 30 s tick.
- **Top three risks:**
  1. A guard predicate that is narrower than the handler's own selection silently stops mail. Mitigation: an hourly unguarded fallback per dispatcher, plus a 7-day comparison of outbox volume.
  2. The sampled-success rule in `run_email_dispatch_tick` stops writing success rows once quiet dispatchers enqueue nothing, so the dashboard shows them stale.
  3. The i18n backoff hides a target that has recovered. Mitigation: the backoff is capped at 24 h, and a success resets it.

### Where production disagrees with the brief

- **i18n failures are not 520s.** Of 467 failures (`runtime_jobs.last_error`, `i18n_target:%`):
  - 281 are `HTTP 500`. Edge logs show they are `canceling statement due to statement timeout` (291× `jsonResponse 500:`).
  - 185 are `HTTP 502 translate failed: The signal has been aborted`, the 30 s LLM timeout at `translate-i18n-batch/index.ts:311-319`.
  - 1 is a 520.
- **`entity_location_completion` is not a claim race.** All 2,300 job results are `{"paused":true,"reason":"batch_provider_unavailable"}`. `photonBatchPaused()` (`_shared/photon-client.ts:87`) is true because `PHOTON_MODE=retired`, so the worker returns at `complete-entity-location/index.ts:20-23` before claiming. Meanwhile `api_private.kick_due_entity_location_worker()` (`99991797870529…:149-168`) sees 10,436 due `pending` rows and re-enqueues every 30 s.
- **`cms-scheduled-publish` is pure SQL, not a runtime job.** It runs 1,360 times/day at 431 ms average over an empty `cms_scheduled_publish` table.
  - The cron command exists in no migration.
  - `content_metadata` has 0 rows and **no** `scheduled_publish_at` column, yet `src/components/cms/editor/WorkflowPanel.tsx:186` writes one. The CMS schedule-publish UI looks broken (**unverified in the UI**).
- **The search queue defects are latent today.** Lifetime `total_failed` is 268 against 11.6 M rows claimed. The queue holds 22 rows and none is duplicated.
- **Disabled automations still run their queued jobs.** `job_claim` never reads `admin_automations.enabled`; `job_enqueue_automation` does.

## 2. Table

| job | evidence | action | trigger or guard | idempotency key | fallback sweep | rollback |
|---|---|---|---|---|---|---|
| `email_tick:email_outbox_dispatch` | 1,314 jobs/day, 1,312 empty; 24 outbox rows in 7 d, 0 open | Guard | outbox row due, or expired and still `queued` | `email_tick:<slug>` (unchanged) | unguarded hourly | restore the previous function body |
| `email_tick:email_group_mentions` | 1,313/day; 0 mentions in 7 d | Guard | mention in last 24 h with no outbox key | same | hourly | same |
| `email_tick:email_journey_dispatch` | 1,313/day; 19 lifecycle events in 7 d, 0 open runs | Guard | unenrolled lifecycle event, or run due/lease expired | same | hourly | same |
| `email_tick:email_operations` | 1,309/day; 0 notices, 0 building audiences, 0 assigning experiments | Guard + slow | state predicates; time-based reminders forced every 15 min | same | every 15 min | same |
| `email_tick:email_trip_invitations` | 1,313/day; 0 invitations in 7 d | Guard | pending, requested, under 24 h old, no outbox key | same | hourly | same |
| `cms-scheduled-publish` | 1,360 cron runs, 0 rows ever; no writer | Delete | none | none | none | `cron.schedule` again and re-enable the registry row |
| `entity_location_completion` | 2,300/2,302 paused | Fix producer | worker extends the lease 30 min when paused | `automation:entity_location_completion` | the 30 s kick still runs | revert the function |
| `i18n_target:*` | 465 failed; `tour_departures/description` 170/172 aborted (consecutive_failures ~60 per locale); 1,537 of 2,572 successes translated 0 | Guard (backoff) + root-cause fixes | `next_run_at` per target | `i18n_target:<id>` | the dispatcher every run | drop the column predicate |
| `search_documents_sync` | `exception when others then null` (`20260816090100…:69-73`) | Fix | record the failure | n/a | §3e | restore the function body |
| `search_reindex_drain` | re-inserts with fresh `created_at`, no attempts (`99991796678818…:131-134`) | Fix | `attempts` + dead table | n/a | — | restore the function body |

## 3. Draft changes (plan only)

### a. Email tick guard

Patch `run_email_dispatch_tick` with an exactly-once `replace()` on the live body, following the precedent of `pg_get_functiondef`-based patches. Insert this before the `insert into runtime_jobs`:

```sql
if v_fn is not null and not public.email_tick_due(r.slug) and exists (
     select 1 from public.runtime_jobs j
      where j.dedupe_key = 'email_tick:'||r.slug
        and j.finished_at > now() - case r.slug when 'email_operations'
                                         then interval '15 minutes'
                                         else interval '60 minutes' end)
then v_skipped := v_skipped || r.slug; continue; end if;
```

```sql
create function public.email_tick_due(p_slug text) returns boolean
language sql stable security definer set search_path = '' as $$
 select case p_slug
  when 'email_outbox_dispatch' then exists (select 1 from public.email_outbox o
     where o.attempts < 8 and ((o.status='queued' and (o.available_at<=now() or o.expires_at<=now()))
        or (o.status='processing' and o.leased_until<now())))
  when 'email_group_mentions' then exists (select 1 from public.email_group_mentions e
     where e.created_at > now()-interval '24 hours'
       and not exists (select 1 from public.email_outbox o
         where o.idempotency_key = encode(extensions.digest('group-mention:'||e.id,'sha256'),'hex')))
  when 'email_trip_invitations' then exists (select 1 from public.trip_member_invitations i
     where i.status='pending' and i.email_requested and not i.email_cancelled
       and i.created_at > now()-interval '24 hours'
       and not exists (select 1 from public.email_outbox o
         where o.idempotency_key = encode(extensions.digest('trip-invitation:'||i.id,'sha256'),'hex')))
  when 'email_journey_dispatch' then exists (select 1 from public.email_journey_runs r
       where r.due_at<=now() and (r.status='waiting' or (r.status='processing' and r.leased_until<now())))
     or exists (select 1 from public.email_lifecycle_events e
       where e.occurred_at > now()-interval '24 hours' /* AND not enrolled: unverified */)
  when 'email_operations' then exists (select 1 from public.email_campaign_audiences where status='building')
     or exists (select 1 from public.email_experiments where status='assigning')
  else true end
$$;
revoke all on function public.email_tick_due(text) from public, anon, authenticated;
```

**Unverified, to read before coding:**
- The exact key encoding for `idempotency_key` (hex vs bytea): `email_group_mention_enqueue`, M-228:120.
- The enrollment link on `email_journey_runs`: `email_journey_enroll`, M-215:161.

If either cannot be matched exactly, that slug's guard returns `true`. In other words, it degrades to today's behaviour, never to silence.

Change the sampled-success window from `10 minutes` to `90 minutes`, so the hourly fallback keeps the dispatcher's status green.

### b. cms-scheduled-publish

Follow the documented retirement order (pattern `20260813100000`):
1. `update admin_automations set enabled=false where slug='cms_scheduled_publish'`.
2. Guarded `cron.unschedule('cms-scheduled-publish')`.

Never delete the registry row.

### c. entity_location_completion

In `complete-entity-location/index.ts`, before returning `paused`, extend the lease:

```ts
await db.from('entity_location_worker_lease').update({ until_at: new Date(Date.now()+30*60e3).toISOString() }).eq('id', true)
```

Both the 30 s kick and the wake trigger (`99991797870801…`) already skip while `until_at > now()`, so one write stops both. Result: at most 48 paused runs/day, and work resumes within 30 min of the mode changing.

### d. i18n dispatcher

- Add a column: `alter table i18n_translation_targets add column next_run_at timestamptz`.
- `trg_runtime_jobs_close_i18n_target` sets it:
  - failed: `now() + least(interval '1 minute' * 2^consecutive_failures, interval '24 hours')`;
  - succeeded with `translated=0`: `now() + interval '6 hours'`;
  - otherwise: NULL.
- The dispatcher adds `and (t.next_run_at is null or t.next_run_at <= now())`.

Root causes, found before any retry is added (none is added):
1. For the `events/description`, `news_articles/title` and `marketplace_listings/title` statement timeouts, take an `EXPLAIN (ANALYZE, BUFFERS)` of the pending-row query at `translate-i18n-batch/index.ts:~236` per table, then add a partial index or a bounded tier read (the `marketplace_due_for_tagging` precedent).
2. `tour_departures/description` has 0 successes. Measure the prompt size; lower its `batch_limit` or raise only that call's LLM timeout under the 150 s job timeout.

### e. Search queue

- `search_documents_sync`: replace `when others then null` with a nested block that increments `search_reindex_drain_stats.enqueue_failed` (new column) and issues `raise warning`. The entity transaction must still never fail.
- `search_reindex_queue`: add `attempts int not null default 0`.
- Drain failure path: re-insert with `attempts = max(attempts)+1` and the original `created_at`. At `attempts >= 5`, insert into `search_reindex_dead (entity_type, entity_id, last_error, failed_at)`, a logged table, instead.
- Sentinel: `check-pipeline-health.mjs` fails on any `enqueue_failed` delta or on any row in `search_reindex_dead`.

### f. Disabled automation (cross-cutting, small)

`job_claim`: `and (j.automation_id is null or exists (select 1 from admin_automations a where a.id=j.automation_id and a.enabled))`.

The job stays queued. Its dedupe key allows one queued job per automation, so re-enabling runs exactly one job rather than a flood.

## 4. Tests

These go in a PGlite harness (`src/lib/__tests__/jobRuntime.test.ts` style), plus Deno tests for the worker change.

1. **Duplicate event:** two ticks in one minute with one due outbox row produce exactly one `email_tick:email_outbox_dispatch` job (`on conflict do nothing`).
2. **Event during an active run:** an outbox row inserted while the job is `running` is not enqueued (dedupe); the next tick sees it due and enqueues it. The row is durable, so the wake is only a hint.
3. **Crash after the side effect:** the job is leased, the provider accepted the send, and the lease expires. With `max_attempts=1` the job closes `partial` and is not requeued. A new tick may re-claim the outbox row, but the gateway's per-`row.id` Durable Object rejects the second send. Assert no second outbox row is created.
4. **Disable/re-enable:** disabling leaves the queued job unclaimed; re-enabling claims exactly one job; the tick enqueues nothing while disabled.
5. **Bulk import:** 10,000 `entity_location_jobs` inserts in one statement produce one wake (statement trigger plus lease), and the guard yields 0 or 1 job per minute.

## 5. Thresholds (7 days after each change)

| metric | success | rollback if |
|---|---|---|
| email tick jobs/day | ≤ 400 | — |
| outbox rows created/day vs prior 7 d (24/7 d) | within ±50% | 0 rows on a day with ≥1 lifecycle event or invitation |
| outbox `queued` older than 15 min | 0 | > 0 |
| `entity_location_completion` jobs/day while retired | ≤ 60 | pending rows not falling within 1 h of the mode change |
| i18n failed jobs/day | ≤ 50 | any target with `next_run_at` NULL and `consecutive_failures > 10` |
| `cms-scheduled-publish` runs | 0 | any row appears in `cms_scheduled_publish` |
| search `enqueue_failed` + dead rows | visible, ≤ 5/day | the drain's `total_failed` grows > 100/day |

## 6. Waves 2 and 3 (outline)

**Wave 2:**
- **DM push.** `dm_push_queue` has columns `sender_name, preview` (verified), drained by `push_realtime` every 5 min. Replace them with a `dm_push_events(message_id, recipient_id)` row written in the message transaction, plus a direct job `dm_push:<message_id>` with `max_attempts=1`. The consumer re-reads the message, consent, block, deleted-user and `safety_gated` state, then sends. The 5-min cron stays as a sweep.
- **Takedowns.** Measure unpublish / `safety_gated` / location-hiding → `search_documents` lag. Today these go through the queue with a 400-row/min drain. Propose a synchronous delete in `search_documents_sync` for those transitions, the way tag `safety_gated` already is (`99991797009649…:83-100`).

**Wave 3, ranked by load removed vs risk:**

| rank | job | evidence |
|---|---|---|
| 1 | `workflow-dispatcher` | guard on `pgmq.q_pipeline_steps` depth; 804/1,313 dispatch 0 |
| 2 | 4× `redirect-*` | each 272/272 empty → guard on its own due tables |
| 3 | `push-dispatcher` | 271/272 empty |
| 4 | `health_signal_snapshot_refresh` | 7.9 h/day, 40/339 failed → slow, or split its probes |
| 5 | `ingestion_wake` | 1,486/day → guard on the staging backlog |
| 6 | `event-description-cleanup` | 930/day |
| 7 | `review-automation` | 616/day |
| 8 | `logo-quality-repair` / `city-factual-backfill` | 271/day each |
| 9 | `backfill-venue-cities` | 358 × 0.3 s, likely also paused by `PHOTON_MODE` |
| 10 | `pipeline-podcast-text` / `marketplace-image-mirror` | each ~270/day at < 1 s |

## Blocking questions

1. Is `PHOTON_MODE=retired` intended long-term? If so, 10,436 pending location rows will never be processed; the lease fix only stops the waste.
2. May `cms_scheduled_publish` be retired outright, given the CMS UI writes a column (`scheduled_publish_at`) that does not exist on `content_metadata`? Fixing CMS scheduling would be a separate task.
