-- Reassert the deployed optimization after legacy synthetic-version migrations.
-- MCP records real timestamps, which sort before the original Spots list SQL.
-- Bound city joins and full card hydration to the requested page.
-- The original window counted wide joined rows before LIMIT: ~5s in production,
-- exceeding the anonymous role's 3s timeout. Preserve filters, ordering and totals.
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
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  return query execute $query$
with signed_in as (select (select auth.uid()) is not null as yes),
eligible as materialized (
  select v.id, 'place'::text as kind, v.name,
         (coalesce(v.images[1], v.logo_url) is not null) as has_image
  from public.venues v
  where ($1 is null or $1 = 'place') and $3 is null
    and v.duplicate_of_id is null and v.closed_at is null and v.slug is not null
    and v.data_source is distinct from 'refuge-restrooms'
    and ((select yes from signed_in) or v.safety_gated is not true)
    and ($4 is null or v.country_id = $4)
    and ($2 is null or $2 = '' or v.name ilike '%' || $2 || '%')
  union all
  select o.id, 'organization', o.name, (o.logo_url is not null)
  from public.organizations o
  where ($1 is null or $1 = 'organization')
    and o.status = 'active' and o.duplicate_of_id is null and o.primary_venue_id is null
    and o.slug is not null
    and ((select yes from signed_in) or o.safety_gated is not true)
    and ($3 is null or o.roles @> array[$3])
    and ($4 is null or o.country_id = $4)
    and ($2 is null or $2 = '' or o.name ilike '%' || $2 || '%')
),
page as materialized (
  select e.*, count(*) over () as total_count
  from eligible e
  order by e.has_image desc, e.name, e.id
  limit greatest(0, least(coalesce($5,48),100))
  offset greatest(0,coalesce($6,0))
),
rows as (
  select v.id, p.kind, v.slug, v.name, v.category, '{}'::text[] as roles,
         coalesce(c.name, v.city) as city, v.country_id, v.latitude, v.longitude,
         coalesce(v.images[1], v.logo_url) as image_url, p.total_count, p.has_image
  from page p
  join public.venues v on p.kind = 'place' and v.id = p.id
  left join public.cities c on c.id = v.city_id
  union all
  select o.id, p.kind, o.slug, o.name, null, coalesce(o.roles, '{}'),
         c.name, o.country_id, o.latitude::numeric, o.longitude::numeric,
         o.logo_url, p.total_count, p.has_image
  from page p
  join public.organizations o on p.kind = 'organization' and o.id = p.id
  left join public.cities c on c.id = o.city_id
)
select r.id,r.kind,r.slug,r.name,r.category,r.roles,r.city,r.country_id,r.latitude,r.longitude,
       r.image_url,r.total_count
from rows r
order by r.has_image desc,r.name,r.id;

$query$ using p_kind,p_q,p_role,p_country_id,p_limit,p_offset;
end;
$function$;
