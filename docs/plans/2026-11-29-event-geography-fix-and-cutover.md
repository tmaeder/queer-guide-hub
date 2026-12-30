# Event geography fix and queue cutover

Production project: `xqeacpakadqfxjxjcewc`. Completed 29 November 2026.
Times below are UTC (Zurich is UTC+1).

## Cause and change

The Ticketmaster source provided Hollywood, California and coordinates
34.0834329, -118.367284. Event commits used `city_pick_in_country`, then a global
name lookup ordered by population. That path selected Hollywood, Florida.
The existing geographic consistency trigger correctly refused the insert.

The canonical `city_resolve_or_create` resolver already contained a
coordinate-backed Hollywood locality mapped to the Los Angeles municipality.
Calling it with the source coordinates returned Los Angeles, Q65, through
`locality_of_municipality`. The relationship is also documented by
[Los Angeles City Planning](https://planning.lacity.gov/plans-policies/community-plan-area/hollywood).

Event commits now call that resolver with country, region, coordinates and
postal evidence, with city creation explicitly disabled. The population/global
fallback is removed. Contradictory or ambiguous evidence still raises a native
commit error; an unknown city may remain unlinked as before. Existing linked
venue precedence and all native consistency triggers remain intact.

Ticketmaster source version **1950** also retains `country_code`, `state`,
`postal_code` and `timezone`. Legacy staged Ticketmaster records recover the
last three fields from their original embedded venue. Empty optional country
codes fall back to populated country names. Adapter date types now describe
the already-existing nullable date output; date behavior is unchanged.

## Real-data validation

Before applying the fix, both original failed event records reproduced the
native geographic exception in a rollback-only transaction.

The canary retried only those two technical rejections, retaining their existing
approved validation/review verdicts and deduplication results. A `geography_retry`
audit event preserved each prior error. No staff decisions or source payloads
were overwritten to force an approval.

Queue run: **13:11:53.038–13:11:55.313**, status `success`.
Native commit: **2 inserted, 0 failed**, no deferral or unfinished checkpoint.

| Ticketmaster source ID | Staging ID | Committed event ID |
| --- | --- | --- |
| `rZ7HnEZ1Afo6Of` | `28d18f44-796e-4386-a300-9b9f7e992a9b` | `b39c2419-97dc-4cbc-a48c-c93987510b5d` |
| `rZ7HnEZ1Afo6rf` | `83227907-524e-4801-b38e-baa278e2cb0c` | `60e93f47-d785-4bb7-bdc2-7774dd001045` |

Both events link to existing Los Angeles city
`3beb0554-c93b-415a-92cd-4adfa40f5615`, region `US-CA`, country `US`, retaining
the exact source coordinates, state California, postal code 90046 and timezone
America/Los_Angeles. No city was created. Each source identity maps to exactly
one event. Replaying the native commits returned `noop` twice.

A fresh Ticketmaster API fetch with keywords `Queer Roast`, country `US`, limit
two returned HTTP 200: fetched two, kept two, staged zero duplicates.

The full-project rollback regression independently verifies fresh native inserts
from both genuine source payloads, using temporary test identities. It checks
an empty country-code fallback, the California locality, the Florida namesake,
unchanged city count and rejection of a deliberately contradictory Florida link.
All test entities and updates roll back; the real queue canary above persisted.

## Consolidation and checks

After the successful canary, a guarded migration verified every queue generation,
native success count and canonical geographic link before removing the whitelist.
Events now use the same limits as the other four domains: two records per claim,
30 claims per hour, at most two concurrent/cooling-down leases globally and one
per domain. Existing child stage flags, review gates and model budgets apply.

The six event drain schedules are retired. Across all five domains, **27 drain
schedules** are now consolidated into the shared dispatcher/recovery path.
Source fetchers and live source DAGs retain their existing ownership.

Verification: **34 TypeScript tests** across adapter/runner/patch and event quality programme tests,
seven isolated PostgreSQL queue suites, the full-project rollback geography
regression, Deno checking of the actual deployed Ticketmaster bundle, and ESLint
for the new adapter test passed. Final registry checks found no orphan crons,
27 queue-stage controls, no independent queue-stage schedules and no event queue
errors. Health advisors were clear; security warning counts remained at baseline.

Migrations:

- `99991795957621_event_coordinate_aware_city_resolution.sql`
- `99991795957828_event_geography_canary_retry.sql`
- `99991795957924_event_ingestion_queue_cutover.sql`
- `99991795958061_event_geo_country_code_fallback.sql`

Production migration versions were reconciled with the allocated local filenames
without re-executing statements. Existing unrelated working changes were retained.

To restore only the event hourly path:

```sql
update public.admin_automations
set enabled=false,lifecycle_state='paused',updated_at=now()
where slug='event_ingestion_queue';
```

The ownership trigger restores the six original jobs, guarded until any active
queue lease expires. Keep the geographic resolver fix in either execution path.
This validation proves the two affected real events and regression cases; it is
not a long-term throughput or reliability study.
