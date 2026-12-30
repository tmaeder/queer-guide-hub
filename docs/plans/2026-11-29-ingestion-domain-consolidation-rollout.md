# Ingestion validation and staged consolidation

Production project: `xqeacpakadqfxjxjcewc`. Validation date: 29 November 2026.
All timestamps below are UTC; add one hour for Zurich.

Subsequent [normal-load validation](2026-11-29-ingestion-normal-load-validation.md)
retained these initial limits after a throughput trial hit a transient Data API
finalization error. See that report for the readiness fix and trial rollback.

## City pilot: live source and replay passed

Invoked the existing GeoNames adapter with dataset `cities15000`, country `CH`,
minimum population 100,000 and limit five. Pipeline run:
`5747ca86-826e-4245-8b63-c4f87b7cadb2`.

Zürich, Winterthur, Lausanne, Geneva and Bern were staged at 12:26:09.258345
and processed at 12:26:29.312309: **20.054 seconds** end to end. All five passed
normalization, validation, deduplication, review and native commit. They matched
five existing Swiss cities and updated those records, creating no new cities.
No stage errors occurred. The queue returned idle with no retries or last error.

Replaying the identical source request returned HTTP 200 and `staged: 0`.
This verifies idempotency for this five-record source cohort; mixed batches and
other countries were not tested by this experiment.

## Additional domain canaries

The shared worker selected only explicitly whitelisted real staging records.
No verdicts were reset to force an approval.

| Domain | Real input | Observed result | Rollout |
| --- | --- | --- | --- |
| Venue | Two Axel hotel records | Both held for human review; no public commit | Expanded |
| Marketplace | Provocateur PRINCESS collar and TITAN harness, already classified relevant | Two existing listings updated through native commit; no new listings | Expanded |
| News | Two RSS records already judged unsuitable | Both rejected by the review gate; no publication | Expanded |
| Personality | Alan Turing, Wikidata Q7251, re-entered through `stage-personality` | Validated, matched and updated existing personality `80b475e2-209e-497e-8e0b-5de1e1c5b569` | Expanded |
| Event | Two recent Ticketmaster records for Hollywood Improv | Initially rejected a city/coordinate conflict; retry passed after resolver fix | Expanded in the follow-up rollout |

The personality staging row was `7bf57ab6-9daf-4fb9-87b0-cab4f3e4c242`.
The marketplace cohort was `3b0c60f4-7fc6-4734-9716-ab49e50f0dff` and
`9bf144f7-61f3-4f35-9ec1-f364951e85ce`. The event cohort was
`28d18f44-796e-4386-a300-9b9f7e992a9b` and
`83227907-524e-4801-b38e-baa278e2cb0c`.

Event source coordinates are 34.0834329, -118.367284, with city Hollywood and
state California. The existing native commit resolver cannot reconcile its city
selection with those coordinates. Its guard blocked publication with
`City conflicts with location coordinates: choose the geographically matching city`.
The queue correctly reported the native commit failure. Geographic resolution
was corrected in the [event follow-up rollout](2026-11-29-event-geography-fix-and-cutover.md).
Both original records then passed a queue canary and were committed with correct
Los Angeles links. Their original failures remain in the audit/run history.

The marketplace canary exercised existing positive verdicts, not a new relevance
classification. The news canary exercised rejection, not a new article publication.
Those paths remain governed by their existing model budgets and publication gates.

## Current production ownership

All five domains now accept ordinary eligible staging records after the event
follow-up canary. Each claim is
limited to two records and 30 claims per hour per domain. The shared worker allows
at most two active or cooling-down leases globally and one per domain. These are
initial adoption limits, not a throughput benchmark.

**27 independent drain schedules** are consolidated into the shared minute
dispatcher and half-hour recovery sweep, including six event schedules retired
after the follow-up canary. The city pilot continues separately.

Individual stage registry flags are retained as kill switches. Consolidated stage
rows have action type `queue_stage` and no independent schedule. Source fetchers
and live source DAGs remain active: the queue excludes records owned by a live
pipeline run. This change consolidates staging drains, not the source adapters.

Recovery is limited to 500 rows per sweep with a share for each enabled domain,
and skips rows with no actionable stage. Human review holds stay held and can
re-enqueue when their evidence or verdict changes. Already committed marketplace
records needing relevance projection are also seeded, at most 500 on cutover.

Workers checkpoint the next stage rather than repeat completed upstream stages.
Orchestration yields within 55 seconds; each HTTP stage has at most 30 seconds.
A ten-minute lease also prevents overlap with an upstream function that outlives
a client timeout. Model/circuit/budget deferrals keep the same stage and back off
for an hour. Native commit failures are counted even when an RPC catches its own
exception. An unchanged actionable row remains visible for recovery.

Existing AI questions, thresholds, budgets, staff decisions, deduplication rules,
image filtering and canonical write guards are preserved. Existing deployed Edge
bundles were patched additively to accept a validated explicit cohort of 1–10 IDs;
requests without a cohort retain their existing behavior. SQL batch commits apply
the same cohort before LIMIT through a transaction-local setting.

## Verification

- 22 TypeScript tests passed across the city runner, domain runner and deployed
  bundle cohort patch compatibility.
- Seven isolated PostgreSQL suites passed, including native commit scoping,
  global capacity, per-domain exclusion, hourly claim caps, child pauses,
  recovery fairness, review holds and timeout cooldown.
- New Edge worker passed Deno type checking. New TypeScript tests passed ESLint.
- An unauthenticated production worker request returned HTTP 401.
- Supabase health advisors reported no findings. Security warning counts stayed
  at the baseline: mutable search path 3, anonymous security-definer execution 7,
  authenticated security-definer execution 20. Private queue tables intentionally
  have RLS enabled with no public policies and service-only functions.
- By 13:02 UTC, six expanded batches had completed without worker errors:
  marketplace three, news two, venue one. Personality had no additional pending
  source records after its successful canary. No expanded domain had a queue
  error. Registry checks found zero orphan crons, 21 queue-stage controls and no
  independently scheduled queue stages.
  This is a bounded live validation, not a long-term reliability or cost study.
- All five new production migration names were checked against their allocated
  local versions. The repository-wide migration guard could not verify 46 other
  pending files against remote history because its CLI access token was absent;
  those files were not changed by this rollout. Applied SQL statements were not
  re-executed during version reconciliation.

## Rollback and diagnosis

Disable only the affected domain parent:

```sql
update public.admin_automations
set enabled=false, lifecycle_state='paused', updated_at=now()
where slug='marketplace_ingestion_queue';
```

The ownership trigger restores that domain's original cron actions and schedules.
Their commands remain guarded until the last queue lease/cooldown expires. Queue
records are retained. Do not force-clear a lease while an upstream request may
still be running, and do not re-enable previously auto-paused child jobs.

```sql
select c.domain,a.enabled,c.batch_size,c.max_batches_per_hour,
       c.claimed_in_hour,c.validation_ids
from api_private.ingestion_domain_controls c
join public.admin_automations a on a.slug=c.parent_slug;

select domain,staging_id,stage_cursor,generation,processed_generation,
       next_attempt_at,lease_expires_at,last_error,last_summary
from api_private.ingestion_domain_queue
where generation>processed_generation or last_error is not null;

select automation_slug,status,started_at,finished_at,error,summary
from public.admin_automation_runs
where automation_slug in(select parent_slug from api_private.ingestion_domain_controls)
order by started_at desc limit 20;
```

Schema and operational rollout migrations are separate: queue infrastructure,
canonical commit cohort support, genuine source canaries, evidence-gated healthy
cutover and fair recovery. Canary activation requires actual source records;
cutover requires a completed successful semantic run for the whole selected
cohort and no outstanding queue errors or leases.
