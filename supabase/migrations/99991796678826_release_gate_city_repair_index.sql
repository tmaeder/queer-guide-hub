-- gate_snapshots_refresh: index the city_country_mismatch gate.
--
-- Measured 2026-12-07 on prod: refresh_gate_snapshots took ~80-116 s every
-- 20 min (~7,500 s/day); release_gate_checks was the largest part (~38 s).
-- EXPLAIN (ANALYZE, BUFFERS) of release_gate_checks_raw read 237,264 buffers,
-- and 115,056 of them were the city_country_mismatch gate: it scans cities
-- twice and evaluates enrichment_status #>> '{country_repair,state}' on every
-- row, which detoasts the jsonb (57.7k buffers per scan of a 5.6k-page heap).
-- The gate counts rows in three open states; there are 0 today.
--
-- A partial expression index on exactly the gate's predicate turns both scans
-- into empty index scans: 115,056 -> 5 buffers for the gate, 237,264 ->
-- 108,088 for release_gate_checks_raw. The gate's text is unchanged; the
-- planner matches the predicate.
--
-- The index was built on prod with CREATE INDEX CONCURRENTLY before this
-- migration (a transactional build takes a SHARE lock on cities, which the
-- enrichment crons write continuously). Here it is created only where missing.

do $idx$
begin
  if to_regclass('public.cities_country_repair_open_idx') is null then
    create index cities_country_repair_open_idx
      on public.cities ((enrichment_status #>> '{country_repair,state}'))
      where duplicate_of_id is null
        and (enrichment_status #>> '{country_repair,state}')
            in ('proposed', 'blocked_coord_name_conflict', 'data_unavailable');
  end if;
end
$idx$;

do $verify$
begin
  if not exists (
    select 1 from pg_index i
    where i.indexrelid = to_regclass('public.cities_country_repair_open_idx')
      and i.indisvalid
  ) then
    raise exception 'release_gate_city_repair_index: index missing or invalid';
  end if;
end
$verify$;
