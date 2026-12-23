-- City pages timed out on search_events and the nearby-cities list.
--
-- 1. search_events was a LANGUAGE sql function with SET search_path, so it is
--    never inlined and PostgREST's repeated calls settle on a GENERIC plan.
--    The generic plan cannot see which arm of the city/country OR applies and
--    reads ~18.7k buffers: Berlin took 3.15 s as anon (the anon limit is 3 s).
--    The same query with literal values plans a BitmapOr on
--    events_line_station_dates_idx + idx_events_unlinked_country_city_normalized
--    and runs in 0.23 s (560 buffers). plpgsql with plan_cache_mode = force_custom_plan re-plans
--    each call with the real parameter values. The query text is unchanged
--    (column references win over the RETURNS TABLE names), so results and
--    grants are identical.
--
-- 2. useNearbyCities reads every major city or capital with coordinates
--    (367 rows) and seq-scanned all 21k cities: 1.43 s. A partial index over
--    exactly that predicate makes it an index-only scan.

create or replace function public.search_events(
  p_city text default null::text,
  p_event_type text default null::text,
  p_start timestamp with time zone default null::timestamp with time zone,
  p_end timestamp with time zone default null::timestamp with time zone,
  p_tags text[] default null::text[],
  p_accessibility_attributes text[] default null::text[],
  p_target_groups text[] default null::text[],
  p_search text default null::text,
  p_include_past boolean default false,
  p_limit integer default 24,
  p_offset integer default 0,
  p_city_id uuid default null::uuid,
  p_country_id uuid default null::uuid
)
returns table(total bigint, event jsonb)
language plpgsql
stable
set search_path to 'public'
set plan_cache_mode to 'force_custom_plan'
as $function$
#variable_conflict use_column
begin
  return query
  with filtered as (
    select e.*
    from public.events e
    where e.status = 'active'
      and coalesce(e.review_status, 'approved') not in ('rejected', 'archived', 'pending', 'pending_review')
      and e.duplicate_of_id is null
      and (e.series_next or coalesce(p_include_past, false)
           or p_start is not null or p_end is not null)
      and (e.parent_event_id is null or coalesce(p_include_past, false)
           or p_start is not null or p_end is not null
           or nullif(btrim(p_search), '') is not null
           or nullif(p_event_type, '') is not null
           or cardinality(p_tags) > 0
           or cardinality(p_accessibility_attributes) > 0
           or cardinality(p_target_groups) > 0)
      and (case when p_include_past then e.start_date <= now()
                else coalesce(e.end_date, e.start_date) >= now() end)
      and (
        (p_city_id is not null and (
          e.city_id = p_city_id
          or (
            e.city_id is null
            and p_city is not null
            and p_country_id is not null
            and e.country_id = p_country_id
            and public.immutable_unaccent(lower(btrim(e.city)))
                = public.immutable_unaccent(lower(btrim(p_city)))
          )
        ))
        or (p_city_id is null and (
          p_city is null
          or public.immutable_unaccent(lower(e.city))
             ilike '%' || public.immutable_unaccent(lower(p_city)) || '%'
        ) and (p_country_id is null or e.country_id = p_country_id))
      )
      and (p_event_type is null or e.event_type = p_event_type)
      and (p_end is null or e.start_date <= p_end)
      and (p_start is null or coalesce(e.end_date, e.start_date) >= p_start)
      and (p_tags is null or e.tags && p_tags)
      and (p_accessibility_attributes is null or e.accessibility_attributes && p_accessibility_attributes)
      and (p_target_groups is null or e.target_groups && p_target_groups)
      and (p_search is null
           or e.title ilike '%' || p_search || '%'
           or e.description ilike '%' || p_search || '%')
  ),
  counted as (select count(*)::bigint as total from filtered),
  paged as (
    select f.*
    from filtered f
    order by f.is_featured desc,
             case when p_include_past then f.start_date end desc,
             case when not p_include_past then f.start_date end asc
    limit greatest(coalesce(p_limit, 24), 1)
    offset greatest(coalesce(p_offset, 0), 0)
  )
  select
    (select total from counted),
    to_jsonb(p) || jsonb_build_object(
      'parent', case when parent.id is null then null else jsonb_build_object(
        'id', parent.id, 'slug', parent.slug, 'title', parent.title) end,
      'venues',
      case when v.id is null then null else jsonb_build_object(
        'id', v.id, 'name', v.name, 'address', v.address, 'city', v.city,
        'state', v.state, 'country', v.country, 'phone', v.phone,
        'website', v.website, 'email', v.email) end
    )
  from paged p
  left join public.venues v on v.id = p.venue_id
  left join public.events parent on parent.id = p.parent_event_id;
end;
$function$;

create index if not exists cities_hub_coords_idx
  on public.cities (id)
  where duplicate_of_id is null
    and (is_major_city or is_capital)
    and latitude is not null
    and longitude is not null;

do $verify$
begin
  if (select prolang from pg_proc where oid = 'public.search_events'::regproc)
     <> (select oid from pg_language where lanname = 'plpgsql') then
    raise exception 'search_events is not plpgsql';
  end if;
  if not exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'cities_hub_coords_idx') then
    raise exception 'cities_hub_coords_idx missing';
  end if;
end
$verify$;
