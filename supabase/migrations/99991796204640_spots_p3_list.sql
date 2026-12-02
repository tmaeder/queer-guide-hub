-- Spots P3: list_spots() — one directory over places (venues) and organisations.
--
-- Same shape as list_organizations: a SECURITY DEFINER body in api_private behind a thin
-- public wrapper, because `spots` itself grants nothing to anon/authenticated (P0). The
-- visibility rules are copied from the two lists this replaces, not reinvented:
--   places        = api_private.rpc_venues_ranked: not a duplicate, not closed, not a
--                   refuge-restrooms toilet row, safety-gated only for signed-in callers.
--   organisations = api_private.list_organizations: status 'active', not a duplicate,
--                   safety-gated only for signed-in callers. Additionally excluded: an org
--                   with a primary_venue_id. Those ~3k are a venue's own identity (the
--                   unfolded shadows); the venue already lists the same place.
--
-- p_kind: null = both, 'place', 'organization'. p_role filters organisations by role
-- (support, advocacy, seller, publisher, ...); with a role set, places are not returned.

create or replace function api_private.list_spots(
  p_kind text default null,
  p_q text default null,
  p_role text default null,
  p_country_id uuid default null,
  p_limit integer default 48,
  p_offset integer default 0
)
returns table (
  id uuid, kind text, slug text, name text, category text, roles text[], city text,
  country_id uuid, latitude numeric, longitude numeric, image_url text, total_count bigint
)
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  with signed_in as (select (select auth.uid()) is not null as yes),
  spot_rows as (
    select v.id, 'place'::text as kind, v.slug, v.name, v.category, '{}'::text[] as roles,
           coalesce(c.name, v.city) as city, v.country_id, v.latitude, v.longitude,
           coalesce(v.images[1], v.logo_url) as image_url
    from public.venues v
    left join public.cities c on c.id = v.city_id
    where (p_kind is null or p_kind = 'place') and p_role is null
      and v.duplicate_of_id is null and v.closed_at is null and v.slug is not null
      and v.data_source is distinct from 'refuge-restrooms'
      and ((select yes from signed_in) or v.safety_gated is not true)
      and (p_country_id is null or v.country_id = p_country_id)
      and (p_q is null or p_q = '' or v.name ilike '%' || p_q || '%')
    union all
    select o.id, 'organization', o.slug, o.name, null, coalesce(o.roles, '{}'),
           c.name, o.country_id, o.latitude::numeric, o.longitude::numeric, o.logo_url
    from public.organizations o
    left join public.cities c on c.id = o.city_id
    where (p_kind is null or p_kind = 'organization')
      and o.status = 'active' and o.duplicate_of_id is null and o.primary_venue_id is null
      and o.slug is not null
      and ((select yes from signed_in) or o.safety_gated is not true)
      and (p_role is null or o.roles @> array[p_role])
      and (p_country_id is null or o.country_id = p_country_id)
      and (p_q is null or p_q = '' or o.name ilike '%' || p_q || '%')
  )
  select r.*, count(*) over () as total_count
  from spot_rows r
  order by (r.image_url is not null) desc, r.name, r.id
  limit greatest(0, least(coalesce(p_limit, 48), 100)) offset greatest(0, coalesce(p_offset, 0));
$$;

create or replace function public.list_spots(
  p_kind text default null,
  p_q text default null,
  p_role text default null,
  p_country_id uuid default null,
  p_limit integer default 48,
  p_offset integer default 0
)
returns table (
  id uuid, kind text, slug text, name text, category text, roles text[], city text,
  country_id uuid, latitude numeric, longitude numeric, image_url text, total_count bigint
)
language sql
stable
set search_path to ''
as $$
  select * from api_private.list_spots(p_kind => $1, p_q => $2, p_role => $3,
                                       p_country_id => $4, p_limit => $5, p_offset => $6)
$$;

revoke execute on function api_private.list_spots(text, text, text, uuid, integer, integer) from public;
revoke execute on function public.list_spots(text, text, text, uuid, integer, integer) from public;
grant execute on function api_private.list_spots(text, text, text, uuid, integer, integer)
  to anon, authenticated, service_role;
grant execute on function public.list_spots(text, text, text, uuid, integer, integer)
  to anon, authenticated, service_role;

do $verify$
begin
  if not (select prosecdef from pg_proc
          where oid = 'api_private.list_spots(text,text,text,uuid,integer,integer)'::regprocedure) then
    raise exception 'api_private.list_spots must be SECURITY DEFINER (spots grants nothing)';
  end if;
  if (select prosecdef from pg_proc
      where oid = 'public.list_spots(text,text,text,uuid,integer,integer)'::regprocedure) then
    raise exception 'public.list_spots must stay an INVOKER wrapper';
  end if;
  -- A migration has no JWT, so this runs as a signed-out caller: no gated row may come back.
  if exists (select 1 from public.list_spots(p_limit => 100) l
             join public.spots s on s.id = l.id where s.safety_gated) then
    raise exception 'list_spots returned a safety-gated spot to a signed-out caller';
  end if;
end
$verify$;
