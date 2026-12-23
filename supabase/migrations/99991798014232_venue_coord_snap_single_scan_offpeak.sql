-- venue_coord_snap stalled the whole cron fleet every morning.
--
-- It ran daily at 06:30 UTC, the busiest cron minute of the day, and took
-- 195-263 s (2026-12-16..23) to snap 0-13 venues. Its cron command was
-- `SET statement_timeout='300s'; SELECT ...`. In this pg_cron (libpq mode) the
-- scheduler starts no other job while the second statement of a multi-statement
-- command runs, so every job due 06:30-06:34 waited, and 16-25 a day failed
-- with "job startup timeout", including the 06:33 gate_snapshots_refresh.
--
-- The time went into venues_misplaced(NULL), called twice: a nearest-city
-- lookup for each of ~12.5k venues more than 8 km from their city. Only venues
-- with no usable address can be snapped (214 on 2026-12-23); the rest go to
-- the geocoder. The rewrite does the nearest-city lookup for those candidates
-- only, with the same rules venues_misplaced applies, and reports the
-- candidate count instead of a second full scan (nothing reads
-- still_misplaced). That fits the 120 s default, so the cron command becomes
-- the single statement `SELECT public.run_venue_coord_snap();`.
--
-- It also moves to 10:17 UTC: off the :30 slot and before the 13-22 UTC peak.

create or replace function public.run_venue_coord_snap()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
DECLARE
  v_automation_id uuid;
  v_run_id        bigint;
  v_enabled       boolean;
  v_started_at    timestamptz := now();
  v_changed       int := 0;
  v_candidates    int := 0;
BEGIN
  SELECT id, enabled INTO v_automation_id, v_enabled
  FROM public.admin_automations WHERE slug = 'venue_coord_snap';

  INSERT INTO public.admin_automation_runs
    (automation_id, automation_slug, started_at, status, items_examined, items_changed)
  VALUES (v_automation_id, 'venue_coord_snap', v_started_at, 'success', 0, 0)
  RETURNING id INTO v_run_id;

  IF v_enabled IS DISTINCT FROM true THEN
    UPDATE public.admin_automation_runs
      SET finished_at=now(), summary=jsonb_build_object('skipped',true,'reason','paused') WHERE id=v_run_id;
    UPDATE public.admin_automations SET last_run_at=v_started_at, last_run_status='paused' WHERE id=v_automation_id;
    RETURN jsonb_build_object('skipped',true,'reason','paused');
  END IF;

  -- Same rules as venues_misplaced, limited to venues without a usable
  -- address (is_geocodable = false there).
  CREATE TEMP TABLE _venue_snap_candidates ON COMMIT DROP AS
  SELECT v.id AS venue_id, v.city_id,
         coalesce(v.country_id, c.country_id) AS eff_country_id,
         v.latitude AS cur_lat, v.longitude AS cur_lng,
         c.latitude AS clat, c.longitude AS clng,
         extensions.ST_DistanceSphere(
           extensions.ST_MakePoint(v.longitude::float, v.latitude::float),
           extensions.ST_MakePoint(c.longitude::float, c.latitude::float)) / 1000.0 AS km_linked
  FROM public.venues v
  JOIN public.cities c ON c.id = v.city_id
  WHERE v.duplicate_of_id IS NULL
    AND v.latitude IS NOT NULL AND v.longitude IS NOT NULL
    AND c.latitude IS NOT NULL AND c.longitude IS NOT NULL
    AND NOT (v.address IS NOT NULL
             AND length(btrim(v.address)) >= 6
             AND lower(btrim(v.address)) <> lower(btrim(v.name)))
    AND extensions.ST_DistanceSphere(
          extensions.ST_MakePoint(v.longitude::float, v.latitude::float),
          extensions.ST_MakePoint(c.longitude::float, c.latitude::float)) > 8000;

  SELECT count(*) INTO v_candidates FROM _venue_snap_candidates;

  WITH targets AS (
    SELECT b.*
    FROM _venue_snap_candidates b
    LEFT JOIN LATERAL (
      SELECT extensions.ST_DistanceSphere(
               extensions.ST_MakePoint(b.cur_lng::float, b.cur_lat::float),
               extensions.ST_MakePoint(c2.longitude::float, c2.latitude::float)) / 1000.0 AS km
      FROM public.cities c2
      WHERE c2.id <> b.city_id
        AND c2.latitude IS NOT NULL AND c2.longitude IS NOT NULL
        AND (b.eff_country_id IS NULL OR c2.country_id = b.eff_country_id)
      ORDER BY extensions.ST_MakePoint(c2.longitude::float, c2.latitude::float)
               OPERATOR(extensions.<->) extensions.ST_MakePoint(b.cur_lng::float, b.cur_lat::float)
      LIMIT 1
    ) n ON true
    WHERE b.km_linked > 50.0
       OR (n.km IS NOT NULL AND n.km < b.km_linked)
  ),
  logged AS (
    INSERT INTO public.venue_coord_fixes
      (venue_id, mode, old_lat, old_lng, new_lat, new_lng, city_id, km_before, source)
    SELECT venue_id, 'snap_to_city', cur_lat, cur_lng, clat, clng, city_id,
           round(km_linked::numeric, 2), 'snap'
    FROM targets
    RETURNING venue_id
  ),
  upd AS (
    UPDATE public.venues v
      SET latitude = t.clat, longitude = t.clng, last_refreshed_at = now()
    FROM targets t
    WHERE v.id = t.venue_id
    RETURNING v.id
  )
  SELECT count(*) INTO v_changed FROM upd;

  UPDATE public.admin_automation_runs
    SET finished_at=now(), items_examined=v_candidates, items_changed=v_changed,
        summary=jsonb_build_object('snapped',v_changed,'candidates',v_candidates) WHERE id=v_run_id;
  UPDATE public.admin_automations SET last_run_at=v_started_at, last_run_status='success' WHERE id=v_automation_id;
  RETURN jsonb_build_object('snapped',v_changed,'candidates',v_candidates);
EXCEPTION WHEN OTHERS THEN
  UPDATE public.admin_automation_runs SET finished_at=now(), status='error', error=SQLERRM WHERE id=v_run_id;
  UPDATE public.admin_automations SET last_run_at=v_started_at, last_run_status='error' WHERE id=v_automation_id;
  RAISE;
END;
$function$;

-- Single-statement command: registry first (canonical), then the live job.
update public.admin_automations
   set action = jsonb_set(action, '{command}', to_jsonb('SELECT public.run_venue_coord_snap();'::text)),
       updated_at = now()
 where slug = 'venue_coord_snap'
   and action->>'command' is distinct from 'SELECT public.run_venue_coord_snap();';

do $cmd$
declare
  v_jobid bigint;
begin
  select jobid into v_jobid from cron.job where jobname = 'venue_coord_snap';
  if v_jobid is not null then
    perform cron.alter_job(v_jobid, command => 'SELECT public.run_venue_coord_snap();');
  end if;
end
$cmd$;

select public.cron_reschedule_logged(
  'venue_coord_snap', '17 10 * * *',
  'single statement + move off the 06:30 slot (2026-12-23 cron startup timeouts)');

do $verify$
declare
  v_src text;
begin
  select prosrc into v_src from pg_proc where oid = 'public.run_venue_coord_snap()'::regprocedure;
  if position('venues_misplaced(' in v_src) > 0 then
    raise exception 'run_venue_coord_snap still calls venues_misplaced';
  end if;
  if exists (select 1 from cron.job where jobname = 'venue_coord_snap'
             and (schedule <> '17 10 * * *' or command <> 'SELECT public.run_venue_coord_snap();')) then
    raise exception 'venue_coord_snap cron job was not updated';
  end if;
end
$verify$;
