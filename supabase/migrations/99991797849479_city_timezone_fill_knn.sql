-- run_city_timezone_fill: find the nearest timezone-bearing city through the
-- KNN index instead of a latitude/longitude box with no index.
--
-- Measured 2026-12-21: 7,174 live cities had no timezone and 7,056 of them had
-- never been visited. The filler was correct but slow: the neighbour lookup
-- (bbox + haversine, ordered by haversine) scanned the whole cities table per
-- row, ~0.75 s each, so a 200-row batch took ~150 s and the cron
-- (every 2 hours) cleared ~2,400 a day.
--
-- The lookup now takes the 50 nearest timezone-bearing cities from
-- cities_coord_knn_idx and keeps the first in the same country within 250 km
-- (the same rule as before). The lookup alone: ~46 ms per row (EXPLAIN ANALYZE,
-- 50 rows). The whole function: 100 rows in 39 s (~390 ms per row, dry run on
-- prod, rolled back), so the per-row UPDATE and its triggers are now about half
-- the cost; the lookup was the other half and more.
-- If none of the 50 nearest is in the same country (a city next to a border
-- with a dense neighbour), the single-timezone-country fallback still applies.
-- ponytail: 50-neighbour window; widen it if border cities report unfillable.
--
-- The registry batch goes 200 -> 400 (~160 s against the command's 240 s
-- statement_timeout); the reconciler applies the command.

create or replace function public.run_city_timezone_fill(p_batch integer default 200)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  r record;
  v_tz text;
  v_src text;
  v_filled int := 0;
  v_none int := 0;
begin
  for r in
    select c.id, c.country_id, c.latitude::float8 lat, c.longitude::float8 lng
      from public.cities c
     where c.duplicate_of_id is null
       and nullif(btrim(c.timezone), '') is null
       and c.latitude is not null and c.longitude is not null
       and not (coalesce(c.enrichment_status, '{}'::jsonb) ? 'city_timezone_fill')
     order by c.seo_indexable desc, c.id
     limit greatest(1, p_batch)
     -- skip rows another batch holds instead of waiting on them
     for update of c skip locked
  loop
    v_tz := null; v_src := null;

    select k.timezone into v_tz
      from (
        select n.timezone, n.country_id, n.latitude, n.longitude
          from public.cities n
         where n.latitude is not null and n.longitude is not null
           and n.timezone is not null and n.duplicate_of_id is null and n.id <> r.id
         order by extensions.st_makepoint(n.longitude::float8, n.latitude::float8)
                  operator(extensions.<->) extensions.st_makepoint(r.lng, r.lat)
         limit 50
      ) k
     where k.country_id = r.country_id
       and nullif(btrim(k.timezone), '') is not null
       and public.haversine_m(r.lat::numeric, r.lng::numeric, k.latitude::numeric, k.longitude::numeric) <= 250000
     limit 1;
    if v_tz is not null then
      v_src := 'derived:nearest_city_250km';
    else
      select min(n.timezone) into v_tz
        from public.cities n
       where n.duplicate_of_id is null and n.country_id = r.country_id
         and nullif(btrim(n.timezone), '') is not null
      having count(distinct n.timezone) = 1;
      if v_tz is not null then v_src := 'derived:single_timezone_country'; end if;
    end if;

    if v_tz is not null then
      update public.cities
         set timezone = v_tz,
             field_provenance = coalesce(field_provenance, '{}'::jsonb)
               || jsonb_build_object('timezone', jsonb_build_object('source', v_src, 'at', now())),
             enrichment_status = coalesce(enrichment_status, '{}'::jsonb)
               || jsonb_build_object('city_timezone_fill', jsonb_build_object('at', now(), 'filled', true))
       where id = r.id and nullif(btrim(timezone), '') is null;
      v_filled := v_filled + 1;
    else
      update public.cities
         set enrichment_status = coalesce(enrichment_status, '{}'::jsonb)
               || jsonb_build_object('city_timezone_fill', jsonb_build_object('at', now(), 'filled', false))
       where id = r.id;
      v_none := v_none + 1;
    end if;
  end loop;
  return jsonb_build_object('filled', v_filled, 'unfillable', v_none);
end
$function$;

update public.admin_automations
   set action = jsonb_set(action, '{command}',
         to_jsonb(replace(action->>'command', 'run_city_timezone_fill(200)', 'run_city_timezone_fill(400)'))),
       updated_at = now()
 where slug = 'city_timezone_fill'
   and action->>'command' like '%run_city_timezone_fill(200)%';

do $verify$
declare v_src text := regexp_replace(pg_get_functiondef('public.run_city_timezone_fill(integer)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
begin
  if position('st_makepoint' in v_src) = 0 then
    raise exception 'P1 failed: run_city_timezone_fill does not use the KNN lookup';
  end if;
end $verify$;
