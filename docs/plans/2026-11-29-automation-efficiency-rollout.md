# Automation efficiency rollout — 2026-11-29

Status: deployed to Queer-Guide-1 (`xqeacpakadqfxjxjcewc`).

## Image optimizer and registry

Function logs traced the optimizer's HTTP 500s to its image-claim query hitting
PostgREST's eight-second statement timeout, before image downloads began.
Partial indexes now cover active pending assets in FIFO order and marketplace
asset membership. A production selector measurement changed from 1,580 ms to
25 ms. Cache conditions differed; this is an observed sample, not a guaranteed
speedup or a CPU benchmark.

The optimizer retains a two-minute schedule. Its SQL dispatcher checks for
eligible marketplace assets before issuing HTTP, so an empty marketplace queue
no longer invokes an Edge Function. The throughput supervisor cannot re-enable
a paused optimizer or erase its failure count. The existing retry lane remains
responsible for making failed assets eligible again.

Five previously unregistered jobs were adopted with their existing commands and
cadences: `news_podcast_text_health`, `news_podcast_text`, `gayout-weekly-sync`,
`logo-quality-refresh`, and `logo-quality-repair`. Final registry checks found
zero unmatched live jobs, zero schedule mismatches, and zero disabled rows with
active matching cron jobs.

## SQL changes

- Review worklist: aggregate venue catalogue timestamps once and join them to
  event cases, instead of repeating the city aggregate for each case. An
  equivalence test against production sources compared all grouped case data,
  fingerprints and required roles inside a rollback-only transaction.
- Automatic resolution: call the existing indexed city-reference predicate for
  actual ghost-city candidates instead of materializing references across all
  entity tables on every run. The update-time recheck remains in place.
- Organization folding: detect a second venue with `NOT EXISTS` rather than
  counting all siblings. Existing adoption and audit rules are retained.

Search indexing already coalesces duplicate queue entries and has a time budget;
its implementation and cadence were retained. The admin inbox already has
incremental source caches, so this rollout does not introduce a competing cache.
Post-change SQL samples were successful, but more observations are needed to
attribute sustained resource savings under comparable load.

## City ingestion pilot

City staging writes transactionally mark a durable, private outbox. Statement
transition tables coalesce a batch into one generation. A wakeup is dispatched
through existing pg_net infrastructure; a cheap one-minute tick recovers missed
wakeups. No new Cloudflare services or queue subscriptions were provisioned.

The authenticated Edge worker takes an exclusive lease, then runs bounded
normalize, validate, dedup, review and commit stages in order. Each stage has a
separate transaction. HTTP errors, semantic failures returned with HTTP 200,
and native per-row commit failures remain visible. The worker yields before its
55-second orchestration budget is exhausted; row state and pending generations
preserve work for the next pass. It does not require a live pipeline run ID.

Normalize gains an optional target-table filter over unfinished staging rows.
New city staging rows missing an entity discriminator receive `city`; explicit
mismatches and all validation/review decisions remain untouched. The deployed
normalizer was patched from its live bundle so newer production dependencies,
authentication and other existing behavior were preserved.

Leases last ten minutes. On an error, cooldown retains the lease exclusion until
any potentially orphaned upstream Edge execution has exceeded the documented
[400-second hosted worker limit](https://supabase.com/docs/guides/functions/limits). A client-side fetch abort alone cannot cancel a
remote worker. Successful completion releases the lease immediately. New work
arriving during a lease cannot be acknowledged away by the older generation.

The five original hourly jobs remain enabled and keep their original commands
in `action.city_pilot_original_command`. Their commands run only when the pilot
is disabled and its previous lease has expired, avoiding a competing primary
path. Operator pauses and the existing circuit breaker remain authoritative.

The live empty-queue canary completed all five stages and returned the outbox to
idle with zero attempts and no error. Idle tick samples were 56–75 ms. No public
fixture city was created. Real source traffic still needs to establish throughput
and review latency before this pattern is extended to other domains.

## Verification

```sh
scripts/test-automation-sql.sh
node_modules/.bin/vitest run src/lib/__tests__/cityIngestionPilot.test.ts
npx --yes deno check --no-lock --node-modules-dir=none \
  supabase/functions/city-ingestion-pilot/index.ts \
  supabase/functions/pipeline-normalize/index.ts
node_modules/.bin/eslint src/lib/__tests__/cityIngestionPilot.test.ts
```

The SQL runner creates and destroys its own isolated PostgreSQL cluster. It
checks optimizer pause/failure preservation, registry adoption idempotency,
empty-work dispatch, queue coalescing, overlap rejection, pending generations,
retry cooldown, expired-worker recovery, stale commits, individual stage pauses,
service-only RPC access, and native commit failure reporting without bypassing
human review. Its mock commit test must only run in that scratch cluster.

`supabase/tests/automation/sql_efficiency_equivalence.sql` is a separate
rollback-only comparison against a full project database. The queue regression
also passed in a rollback-only transaction against production. Anonymous requests
to the worker returned HTTP 401. Security advisors added no new warning-level
findings; the private service-only outbox intentionally has RLS and no public
policies.

Migration filenames follow the repository allocator. Production history versions
were reconciled to those filenames without re-executing migration statements.

## Disable the pilot / restore the hourly path

```sql
update public.admin_automations
set enabled=false, lifecycle_state='paused', updated_at=now()
where slug='city_ingestion_pilot';
select public.sync_automations_to_cron(true);
```

The original hourly jobs resume once any previous lease expires. Keep the outbox
for recovery; disabling the pilot does not discard staged rows or review work.
Do not re-enable an auto-paused job through the throughput supervisor.

## Operations queries

The city pilot subsequently passed a five-city live GeoNames validation and an
idempotent replay. Five more staging domains have been consolidated, including
events after a [geographic resolver fix and successful retry](2026-11-29-event-geography-fix-and-cutover.md).
See [live validation and domain rollout](2026-11-29-ingestion-domain-consolidation-rollout.md)
for evidence, adoption limits and per-domain rollback.

```sql
select pending, generation, attempts, next_attempt_at, lease_expires_at,
       last_error, last_summary
from api_private.city_ingestion_queue;

select status, started_at, finished_at, error, summary
from public.admin_automation_runs
where automation_slug in ('city_ingestion_pilot', 'marketplace_image_optimize')
order by started_at desc
limit 30;
```
