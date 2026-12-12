-- venue_geocode_forward has failed with HTTP 500 every few hours since
-- 2026-12-09. The function log names the cause: "Backfill error: 57014
-- canceling statement due to statement timeout".
--
-- The statement is the forward-mode selector in backfill-venue-cities
-- (processForward): venues with no coordinates, an address, and no geocode
-- attempt yet, ORDER BY id LIMIT n. Measured on prod 2026-12-12:
--
--   0 rows match, but the planner estimates 21,762, so it walks venues_pkey
--   in id order filtering every row: 120,668 rows removed, 118,961 buffers,
--   10,607 ms. PostgREST's ceiling is 8 s, so the select itself times out.
--   The backlog count beside it is a 3,054 ms seq scan of the same rows.
--
-- The cohort is small by construction (a row leaves it as soon as it is
-- geocoded or marked attempted), so a partial index with the exact predicate
-- is tiny and makes both statements index-only. Tested on prod in a
-- rolled-back transaction: select 10,607 ms -> 0.03 ms, count 3,054 ms ->
-- 0.04 ms, both "Index Only Scan using" this index.
--
-- The predicate must stay in step with the .is/.or/.not/.neq chain in
-- processForward, or the planner can no longer prove the index applies and
-- the walk comes back. Guarded by src/lib/__tests__/venuesForwardGeocodeIndex.test.ts.
--
-- CREATE INDEX takes a SHARE lock on venues, which blocks writers while the
-- 120k-row build runs. A bounded lock wait with retries, so a long-running
-- writer delays this migration instead of every venue write queueing behind
-- it, and a busy minute does not abort db push for the whole repo.

do $mig$
declare
  v_attempt int := 0;
begin
  loop
    v_attempt := v_attempt + 1;
    begin
      set local lock_timeout = '2s';
      create index if not exists venues_forward_geocode_pending_idx
        on public.venues (id)
        where duplicate_of_id is null
          and (latitude is null or longitude is null)
          and address is not null
          and address <> ''
          and (geocode_attempted is null or geocode_attempted = false);
      exit;
    exception when lock_not_available then
      if v_attempt >= 20 then
        raise;
      end if;
      perform pg_sleep(2);
    end;
  end loop;
end
$mig$;

do $verify$
begin
  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public' and tablename = 'venues'
      and indexname = 'venues_forward_geocode_pending_idx'
  ) then
    raise exception 'venues_forward_geocode_pending_idx was not created';
  end if;
end
$verify$;
