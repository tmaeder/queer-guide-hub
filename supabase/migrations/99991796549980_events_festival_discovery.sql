-- Preserve series collapse; expose matching festival sessions in specific searches.
-- Invoker rights preserve event and parent visibility under RLS.
create or replace function public.search_events(
  p_city text default null,
  p_event_type text default null,
  p_start timestamptz default null,
  p_end timestamptz default null,
  p_tags text[] default null,
  p_accessibility_attributes text[] default null,
  p_target_groups text[] default null,
  p_search text default null,
  p_include_past boolean default false,
  p_limit integer default 24,
  p_offset integer default 0,
  p_city_id uuid default null,
  p_country_id uuid default null
)
returns table(total bigint, event jsonb)
language sql
stable
set search_path to 'public'
as $function$
  with filtered as (
    select e.*
    from public.events e
    where e.status = 'active'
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
$function$;

grant execute on function public.search_events(
  text, text, timestamptz, timestamptz, text[], text[], text[], text,
  boolean, integer, integer, uuid, uuid
) to anon, authenticated, service_role;

-- Publish only coverage state and check time, never crawler URLs, leases or errors.
-- Private scan rows need definer access; event visibility matches events SELECT RLS.
create or replace function public.festival_programme_coverage(p_event_id uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'state', case
      when s.last_status in ('partial', 'partial_error', 'page_limit', 'error') then 'partial'
      when s.last_status = 'no_programme' then 'not_found'
      else 'unverified' end,
    'checked_at', s.last_scanned_at
  )
  from public.events requested
  join public.events edition on edition.id = coalesce(requested.parent_event_id, requested.id)
  left join public.festival_programme_scans s on s.edition_id = edition.id
  where requested.id = p_event_id
    and requested.duplicate_of_id is null and edition.duplicate_of_id is null
    and edition.festival_id is not null
    and (not requested.safety_gated or (select auth.uid()) is not null)
    and (not edition.safety_gated or (select auth.uid()) is not null)
  limit 1;
$$;
revoke all on function public.festival_programme_coverage(uuid) from public;
grant execute on function public.festival_programme_coverage(uuid) to anon, authenticated, service_role;
