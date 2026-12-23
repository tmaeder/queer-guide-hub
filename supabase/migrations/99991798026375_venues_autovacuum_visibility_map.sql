-- venues: let autovacuum rebuild the visibility map within days, not weeks.
--
-- FOUND 2026-12-23 while profiling the release gates (#7114): venues had
-- relpages 15,824 and relallvisible 0, i.e. not one page marked all-visible.
-- Every "index-only" scan on venues therefore visited the heap for every row.
-- release_gate_checks_raw()'s dup_integrity arm read 61k shared blocks, 48k of
-- them for venues (16.6k duplicate rows plus 10k parent probes).
--
-- WHY IT STAYED AT 0. A table rewrite (the 2026-12-22 venues rewrite) creates
-- a new file with an empty visibility map, and only VACUUM sets it again.
-- Autovacuum fires on dead tuples, at
-- autovacuum_vacuum_threshold + scale_factor * live = 1000 + 0.05 * 122,322
-- = ~7,116. The table had 932 dead tuples ~21 h after its last autovacuum, so
-- the next run was about a week away. Inserts have their own trigger, still at
-- the default 0.2 (~25k inserts). Nothing would have set the map for days.
--
-- ONE-OFF REPAIR, done by hand on prod 2026-12-23 11:45 UTC because VACUUM
-- cannot run inside a migration's transaction:
--   VACUUM (INDEX_CLEANUP OFF, PROCESS_TOAST OFF) public.venues;
--   relallvisible 0 -> 15,923 of 15,961 pages (99.8%).
-- (A full VACUUM (ANALYZE) hit the 2 min default statement timeout on this
-- CPU-starved instance; with 932 dead tuples there was no index work worth
-- doing.) Effect on release_gate_checks_raw(), whole-query shared blocks:
--   before 151,931 hit + 5,270 read; after 96,337 hit + 10,756 read.
--   dup_integrity: 61,168 -> 12,628 hit blocks (venues probes now index-only).
-- Wall time is not quoted: the instance is CPU-starved (#7114), and a 1e6-row
-- generate_series alone took 5.8-7.1 s during these measurements.
--
-- THIS MIGRATION keeps the map from decaying that far again. At 0.02 the dead
-- tuple trigger is ~1000 + 2,446 = ~3.4k, and the insert trigger the same, so
-- autovacuum visits venues every few days at the measured churn instead of
-- every week or more. Same fix as content_identity_cache (99991797932181).
-- autovacuum_vacuum_threshold (1000) is kept. A later rewrite still empties
-- the map; run the VACUUM above after one.
--
-- Takes SHARE UPDATE EXCLUSIVE, which does not block reads or writes.

alter table public.venues set (
  autovacuum_vacuum_scale_factor        = 0.02,
  autovacuum_vacuum_insert_scale_factor = 0.02
);

do $verify$
declare
  v_opts text[];
  v_key  text;
begin
  select reloptions into v_opts from pg_class where oid = 'public.venues'::regclass;

  -- P1: both settings landed, and the existing threshold was kept.
  foreach v_key in array array[
    'autovacuum_vacuum_scale_factor=0.02',
    'autovacuum_vacuum_insert_scale_factor=0.02',
    'autovacuum_vacuum_threshold=1000'
  ] loop
    if v_opts is null or not (v_key = any(v_opts)) then
      raise exception 'P1 failed: % missing, venues reloptions are %', v_key, v_opts;
    end if;
  end loop;

  -- P2: autovacuum must not be switched off for venues.
  if 'autovacuum_enabled=false' = any(v_opts) then
    raise exception 'P2 failed: autovacuum is disabled on venues';
  end if;
end
$verify$;
