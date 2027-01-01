-- Index for venues_due_for_osm_accessibility.
--
-- The selector sorts every live venue by
-- enrichment_status->'osm_accessibility'->>'at' and had no index for it:
-- measured 2027-01-01, 1,011 ms and 116k buffers warm. Under load it passed
-- service_role's 8 s statement_timeout, so venue-accessibility-osm answered
-- HTTP 500 ("canceling statement due to statement timeout") — the cause of
-- the three 500s that auto-paused the job on 2026-12-15 and of one failed
-- run on 2027-01-01 17:37.
--
-- With this index the same LIMIT 30 query reads 80 buffers in 0.4 ms (dry
-- run on prod, index built in 0.9 s). The predicate matches the selector's
-- fixed WHERE clauses so the planner can use it.

create index if not exists venues_osm_accessibility_due_idx
  on public.venues (((enrichment_status->'osm_accessibility'->>'at')) asc nulls first, id)
  where duplicate_of_id is null
    and closed_at is null
    and latitude is not null
    and longitude is not null;
