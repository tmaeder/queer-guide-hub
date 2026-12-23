-- city_country_polygon_conflicts: point-in-polygon on geo_boundary_cells, content counts
-- only for the hits. Plus: a health probe that hits the statement timeout records a
-- failure instead of killing the whole refresh run.
--
-- The probe tested ~18k live cities with st_contains against the full country polygons
-- in geo_boundaries (258 rows, 7 MB, detoasted per test) and counted venues + events for
-- every one of them before filtering. In health_signal_snapshot_refresh's rotation it never
-- finished inside 300 s: 46 timed-out runs in 3 days, and no snapshot row ever written.
-- geo_boundary_cells is the ST_Subdivide copy of the same polygons built for exactly this
-- (<= 128 points per cell, iso_a2 per cell, NULL = disputed, which the old join also
-- excluded since NULL <> code is not true). Measured on prod: 46.6 s, 99 hits.
--
-- refresh_health_signal_snapshot caught `when others`, which does not match
-- query_canceled, so a probe that ran into the statement timeout aborted the run and left
-- no trace in health_signal_snapshots. It now catches both.

create or replace function public.city_country_polygon_conflicts(p_min_km numeric default 50)
returns table(city_id uuid, city_name text, city_slug text, stored_code text, polygon_code text,
              km_to_stored numeric, seo_indexable boolean, content_rows integer, verdict text)
language sql
stable security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $function$
  with live as (
    select c.id, c.name, c.slug, co.code stored_code,
           c.latitude, c.longitude, c.seo_indexable
    from public.cities c
    join public.countries co on co.id = c.country_id
    where c.latitude is not null
      and c.longitude is not null
      and c.duplicate_of_id is null
      and coalesce(c.shell_status::text, 'real') not in ('ghost', 'merged')
  ),
  hit as (
    select l.*, b.iso_a2 polygon_code
    from live l
    join lateral (
      select gc.iso_a2,
             (select g.sovereign_iso_a2 from public.geo_boundaries g
               where g.boundary_kind = 'country' and g.iso_a2 = gc.iso_a2 limit 1) sovereign_iso_a2
      from public.geo_boundary_cells gc
      where st_contains(gc.geom, st_setsrid(st_point(l.longitude::float8, l.latitude::float8), 4326))
      limit 1
    ) b on true
    -- keeps a territory polygon from contradicting its own sovereign
    where b.iso_a2 <> l.stored_code
      and coalesce(b.sovereign_iso_a2, '') <> l.stored_code
  ),
  scored as (
    select h.*,
           (select count(*) from public.geo_boundaries s
             where s.boundary_kind = 'country' and s.iso_a2 = h.stored_code) stored_poly,
           (select min(st_distance(s.geom::geography,
                        st_setsrid(st_point(h.longitude::float8, h.latitude::float8), 4326)::geography)) / 1000
              from public.geo_boundaries s
             where s.boundary_kind = 'country' and s.iso_a2 = h.stored_code) km_stored,
           (select gco.name from public.countries gco where gco.code = h.polygon_code) polygon_country
    from hit h
  )
  select s.id, s.name, s.slug, s.stored_code, s.polygon_code,
         round(s.km_stored::numeric, 1),
         s.seo_indexable,
         ((select count(*) from public.venues v where v.city_id = s.id)
        + (select count(*) from public.events e where e.city_id = s.id))::integer,
         case
           when s.stored_poly = 0 then 'abstain_no_polygon_for_stored'
           when s.km_stored >= p_min_km then 'conflict_far'
           when s.polygon_country is not null and s.name ilike '%' || s.polygon_country
                then 'conflict_name_corroborated'
           else 'abstain_border_precision'
         end
  from scored s
  order by s.km_stored desc nulls last;
$function$;

revoke all on function public.city_country_polygon_conflicts(numeric) from public, anon, authenticated;
grant execute on function public.city_country_polygon_conflicts(numeric) to service_role;

do $patch$
declare
  v_def text := pg_get_functiondef('public.refresh_health_signal_snapshot(text)'::regprocedure);
  v_from text := 'exception when others then';
  v_to text := 'exception when others or query_canceled then';
begin
  if position(v_to in v_def) > 0 then
    return;
  end if;
  if (length(v_def) - length(replace(v_def, v_from, ''))) / length(v_from) <> 1 then
    raise exception 'refresh_health_signal_snapshot: handler anchor does not match exactly once';
  end if;
  execute replace(v_def, v_from, v_to);
end
$patch$;

do $verify$
begin
  if position('geo_boundary_cells' in regexp_replace(pg_get_functiondef('public.city_country_polygon_conflicts(numeric)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'city_country_polygon_conflicts does not read geo_boundary_cells';
  end if;
  if position('query_canceled' in regexp_replace(pg_get_functiondef('public.refresh_health_signal_snapshot(text)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'refresh_health_signal_snapshot does not catch query_canceled';
  end if;
  if has_function_privilege('anon', 'public.city_country_polygon_conflicts(numeric)', 'EXECUTE') then
    raise exception 'city_country_polygon_conflicts is executable by anon';
  end if;
end
$verify$;
