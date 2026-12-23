-- find_city_duplicate_candidates took 14.4 s per call (measured 2026-12-23 for
-- 'Tafi Viejo', AR), over the 8 s PostgREST statement timeout. Every call from
-- pipeline-deduplicate timed out, the rpc.find_city_duplicate_candidates breaker
-- stayed open since 2026-12-20, and city ingestion stopped at dedup: of 1,950
-- GeoNames staging rows ever written, 1 was committed. The 1,217 that the
-- quality gate parked then showed up in the admin review queue.
--
-- Cost, per arm, over 21,183 cities: the cross-country "within 25 km" arm ran
-- haversine_m on every row (10.4 s) and trigram similarity on every row (3.0 s).
-- The other three arms are country-scoped and took 26-123 ms.
--
-- Fix: that arm first restricts to a lat/lng box around the point through
-- cities_coord_knn_idx (the expression matches the index, no SRID), then
-- applies the same similarity and exact 25 km tests. The box is wider than
-- 25 km in every direction (0.23 deg latitude ~ 25.6 km; longitude scaled by
-- cos(lat), floored at 0.01, which holds below 89.4 deg), so no row the old arm returned is
-- lost. normalize_name(p_name) is computed once. Results are unchanged; a row two arms
-- match at an identical score and distance now deterministically keeps the
-- country-scoped label (DISTINCT ON previously picked either).
create or replace function public.find_city_duplicate_candidates(
  p_name text, p_country_id uuid default null, p_lat numeric default null,
  p_lng numeric default null, p_limit integer default 10)
returns table(city_id uuid, match_type text, score numeric, distance_m double precision)
language sql stable
set search_path to 'public', 'extensions', 'pg_catalog'
as $function$
  with q as (
    select public.normalize_name(p_name) as nn,
           0.23 / greatest(cos(radians(p_lat::float8)), 0.01) as dlon
  ),
  candidates as (
    -- identity: an exact name key in a known country
    select c.id as cid, 'name_exact_country'::text AS mt, 0.99::numeric AS sc,
           public.haversine_m(p_lat, p_lng, c.latitude, c.longitude) as dm
    from public.cities c, q
    where p_country_id is not null and c.country_id = p_country_id
      and public.normalize_name(c.name) = q.nn and c.duplicate_of_id is null
    union all
    select c.id, 'despaced_exact', 0.97,
           public.haversine_m(p_lat, p_lng, c.latitude, c.longitude)
    from public.cities c
    where p_country_id is not null and c.country_id = p_country_id and c.duplicate_of_id is null
      and length(public.dedup_despace(p_name)) >= 3
      and public.dedup_despace(c.name) = public.dedup_despace(p_name)
    union all
    -- resemblance: review only. Capped at 0.86 so that even a fully agreeing
    -- embedding (0.86 + 0.05 = 0.91) stays under the 0.92 auto-merge bar.
    select c.id, 'name_proximity_country',
           least(extensions.similarity(c.name_normalized, q.nn)::numeric, 0.86),
           public.haversine_m(p_lat, p_lng, c.latitude, c.longitude)
    from public.cities c, q
    where p_country_id is not null and c.country_id = p_country_id
      and extensions.similarity(c.name_normalized, q.nn) > 0.3
      and c.duplicate_of_id is null
    union all
    select c.id, 'name_geo_proximity',
           least(extensions.similarity(c.name_normalized, q.nn)::numeric, 0.86),
           public.haversine_m(p_lat, p_lng, c.latitude, c.longitude)
    from public.cities c, q
    where p_lat is not null and p_lng is not null
      and c.latitude is not null and c.longitude is not null
      and st_makepoint(c.longitude::float8, c.latitude::float8)
          && st_makeenvelope(p_lng::float8 - q.dlon, p_lat::float8 - 0.23,
                             p_lng::float8 + q.dlon, p_lat::float8 + 0.23)
      and c.duplicate_of_id is null
      and extensions.similarity(c.name_normalized, q.nn) > 0.3
      and public.haversine_m(p_lat, p_lng, c.latitude, c.longitude) < 25000
  ),
  best as (select distinct on (cid) cid, mt, sc, dm from candidates order by cid, sc desc, dm asc nulls last, mt desc)
  select cid, mt, sc, dm from best order by sc desc, dm asc nulls last limit p_limit;
$function$;

-- The breaker opened on timeouts, not on a fault in the data; let the next
-- dedup run try again instead of waiting out a stale failure count.
update public.api_circuit_breakers
   set state = 'closed', failure_count = 0, open_until = null, updated_at = now()
 where api_name = 'rpc.find_city_duplicate_candidates' and state <> 'closed';
