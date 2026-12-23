-- venue_coord_snap stalled the whole cron fleet every morning.
--
-- It ran daily at 06:30 UTC, the busiest cron minute of the day, and took
-- 195-263 s (2026-12-16..23) to snap 0-13 venues. It called
-- venues_misplaced(NULL) TWICE: once for the targets, once more only to count
-- what was left. Each call computes a nearest-city lookup for ~9.6k venues.
-- While it ran, 16-25 other cron jobs a day failed with "job startup timeout",
-- including the 06:33 gate_snapshots_refresh, which left the PR gates
-- without a fresh snapshot for an hour.
--
-- 1. Scan once into a temp table; the leftover count is that set minus the
--    venues just snapped (snapping moves a venue onto its city's centroid,
--    so it is no longer misplaced).
-- 2. Move it to 10:17 UTC: off the :30 slot, and before the 13-22 UTC peak.
--
-- The function body is patched in place from pg_get_functiondef rather than
-- restated, and each anchor must match exactly once.

do $patch$
declare
  v_src text;
  v_new text;
  a1 constant text := '  WITH targets AS (';
  a2 constant text := 'FROM public.venues_misplaced(NULL) m';
  a3 constant text := 'SELECT count(*) INTO v_examined FROM public.venues_misplaced(NULL);';
  n int;
begin
  select pg_get_functiondef('public.run_venue_coord_snap()'::regprocedure) into v_src;
  if position('_venue_misplaced' in v_src) > 0 then
    raise notice 'run_venue_coord_snap already scans once; skipping';
    return;
  end if;
  foreach v_new in array array[a1, a2, a3] loop
    n := (length(v_src) - length(replace(v_src, v_new, ''))) / length(v_new);
    if n <> 1 then
      raise exception 'run_venue_coord_snap: anchor % matched % times', v_new, n;
    end if;
  end loop;
  v_new := replace(v_src, a1,
    E'  DROP TABLE IF EXISTS _venue_misplaced;\n'
    || E'  CREATE TEMP TABLE _venue_misplaced ON COMMIT DROP AS\n'
    || E'    SELECT * FROM public.venues_misplaced(NULL);\n\n'
    || a1);
  v_new := replace(v_new, a2, 'FROM _venue_misplaced m');
  v_new := replace(v_new, a3,
    'SELECT count(*) - v_changed INTO v_examined FROM _venue_misplaced;');
  execute v_new;
end
$patch$;

select public.cron_reschedule_logged(
  'venue_coord_snap', '17 10 * * *',
  'single scan + move off the 06:30 slot (2026-12-23 cron startup timeouts)');

do $verify$
declare
  v_src text;
begin
  select regexp_replace(prosrc, '--[^' || chr(10) || ']*', '', 'g') into v_src
  from pg_proc where oid = 'public.run_venue_coord_snap()'::regprocedure;
  if (length(v_src) - length(replace(v_src, 'venues_misplaced(NULL)', '')))
       / length('venues_misplaced(NULL)') <> 1 then
    raise exception 'run_venue_coord_snap must call venues_misplaced exactly once';
  end if;
  if exists (select 1 from cron.job where jobname = 'venue_coord_snap' and schedule <> '17 10 * * *') then
    raise exception 'venue_coord_snap was not rescheduled';
  end if;
end
$verify$;
