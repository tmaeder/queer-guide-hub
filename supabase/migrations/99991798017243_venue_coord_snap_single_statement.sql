-- venue_coord_snap: ~40 s instead of ~4 min, as one cron statement.
--
-- The daily job (`SET statement_timeout='300s'; SELECT run_venue_coord_snap();`)
-- took 195-263 s, and while the SELECT of a multi-statement command runs,
-- pg_cron here (1.6, libpq mode) launches no other job: on 2026-12-21..23
-- nothing started 06:31-06:33, then 89 jobs launched at 06:34:00 and a dozen
-- failed with "job startup timeout", gate_snapshots_refresh among them
-- (see 99991798017234).
--
-- It spent that time on venues_misplaced(NULL), called twice: a nearest-city
-- search for every venue > 8 km from its city (~10k rows), once to pick
-- targets and again only to report a "still_misplaced" count. It snaps 0-1
-- venues a day.
--
-- The snap only touches venues with no geocodable address, so the target
-- query now filters to those first (214 of the ~10k on 2026-12-23) and runs
-- the nearest-city lookup only where it decides the outcome (8-50 km; above
-- 50 km a venue is misplaced regardless). The rule is unchanged: same
-- geocodable test, same 8 / 50 km thresholds, same "nearest other city in the
-- same country, by <->" comparison as venues_misplaced, which stays as it is
-- for the admin dry run. The summary reports `examined` (candidates > 8 km)
-- instead of the full-scan `still_misplaced` count. Measured on prod: 41 s,
-- 0 targets, matching the 0 snapped on the last two runs.
--
-- At ~40 s the job fits the 120 s default statement_timeout, so the cron
-- command drops its SET and is a single statement.

create or replace function public.run_venue_coord_snap()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_automation_id uuid;
  v_run_id        bigint;
  v_enabled       boolean;
  v_started_at    timestamptz := now();
  v_changed       int := 0;
  v_examined      int := 0;
begin
  select id, enabled into v_automation_id, v_enabled
  from public.admin_automations where slug = 'venue_coord_snap';

  insert into public.admin_automation_runs
    (automation_id, automation_slug, started_at, status, items_examined, items_changed)
  values (v_automation_id, 'venue_coord_snap', v_started_at, 'success', 0, 0)
  returning id into v_run_id;

  if v_enabled is distinct from true then
    update public.admin_automation_runs
      set finished_at = now(), summary = jsonb_build_object('skipped', true, 'reason', 'paused') where id = v_run_id;
    update public.admin_automations set last_run_at = v_started_at, last_run_status = 'paused' where id = v_automation_id;
    return jsonb_build_object('skipped', true, 'reason', 'paused');
  end if;

  create temp table _coord_snap_candidates on commit drop as
  with base as materialized (
    select v.id as venue_id, v.city_id,
           coalesce(v.country_id, c.country_id) as eff_country_id,
           v.latitude::float as vlat, v.longitude::float as vlng,
           c.latitude as clat, c.longitude as clng,
           extensions.ST_DistanceSphere(extensions.ST_MakePoint(v.longitude::float, v.latitude::float),
                                        extensions.ST_MakePoint(c.longitude::float, c.latitude::float)) / 1000.0 as km_linked
      from public.venues v
      join public.cities c on c.id = v.city_id
     where v.duplicate_of_id is null
       and v.latitude is not null and v.longitude is not null
       and c.latitude is not null and c.longitude is not null
       -- no geocodable address (same test as the misplaced-venues report)
       and not coalesce(v.address is not null
                        and length(btrim(v.address)) >= 6
                        and lower(btrim(v.address)) <> lower(btrim(v.name)), false)
  )
  select b.*, n.km as other_km
    from base b
    left join lateral (
      select extensions.ST_DistanceSphere(extensions.ST_MakePoint(b.vlng, b.vlat),
               extensions.ST_MakePoint(c2.longitude::float, c2.latitude::float)) / 1000.0 as km
        from public.cities c2
       where b.km_linked between 8.0 and 50.0
         and c2.id <> b.city_id
         and c2.latitude is not null and c2.longitude is not null
         and (b.eff_country_id is null or c2.country_id = b.eff_country_id)
       order by extensions.ST_MakePoint(c2.longitude::float, c2.latitude::float)
                operator(extensions.<->) extensions.ST_MakePoint(b.vlng, b.vlat)
       limit 1
    ) n on true
   where b.km_linked > 8.0;

  select count(*) into v_examined from _coord_snap_candidates;

  with targets as (
    select * from _coord_snap_candidates
     where km_linked > 50.0 or (other_km is not null and other_km < km_linked)
  ),
  logged as (
    insert into public.venue_coord_fixes
      (venue_id, mode, old_lat, old_lng, new_lat, new_lng, city_id, km_before, source)
    select venue_id, 'snap_to_city', vlat::numeric, vlng::numeric, clat, clng, city_id,
           round(km_linked::numeric, 2), 'snap'
      from targets
    returning venue_id
  ),
  upd as (
    update public.venues v
       set latitude = t.clat, longitude = t.clng, last_refreshed_at = now()
      from targets t
     where v.id = t.venue_id
    returning v.id
  )
  select count(*) into v_changed from upd;

  update public.admin_automation_runs
    set finished_at = now(), items_examined = v_examined, items_changed = v_changed,
        summary = jsonb_build_object('snapped', v_changed, 'examined', v_examined) where id = v_run_id;
  update public.admin_automations set last_run_at = v_started_at, last_run_status = 'success' where id = v_automation_id;
  return jsonb_build_object('snapped', v_changed, 'examined', v_examined);
exception when others then
  update public.admin_automation_runs set finished_at = now(), status = 'error', error = sqlerrm where id = v_run_id;
  update public.admin_automations set last_run_at = v_started_at, last_run_status = 'error' where id = v_automation_id;
  raise;
end
$function$;

-- Registry is canonical (sync_automations_to_cron rewrites cron.job from it);
-- cron.alter_job applies it now.
do $apply$
declare
  v_cmd   text := 'SELECT public.run_venue_coord_snap();';
  v_jobid bigint;
begin
  update public.admin_automations
     set action = jsonb_set(action, '{command}', to_jsonb(v_cmd)), updated_at = now()
   where slug = 'venue_coord_snap';

  select jobid into v_jobid from cron.job where jobname = 'venue_coord_snap';
  if v_jobid is not null then
    perform cron.alter_job(v_jobid, command => v_cmd);
  end if;
end
$apply$;

do $verify$
begin
  if exists (select 1 from public.admin_automations
              where slug = 'venue_coord_snap'
                and action->>'command' is distinct from 'SELECT public.run_venue_coord_snap();') then
    raise exception 'P1 failed: registry command not updated';
  end if;
  if exists (select 1 from cron.job where jobname = 'venue_coord_snap'
              and command is distinct from 'SELECT public.run_venue_coord_snap();') then
    raise exception 'P1 failed: cron.job command not updated';
  end if;
  if position('venues_misplaced' in regexp_replace(pg_get_functiondef('public.run_venue_coord_snap()'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) > 0 then
    raise exception 'P2 failed: run_venue_coord_snap still scans venues_misplaced';
  end if;
end
$verify$;
