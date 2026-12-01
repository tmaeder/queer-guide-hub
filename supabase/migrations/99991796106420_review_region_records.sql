-- Review queue: list the geography cases that are blocked on relinking, so they are not just
-- "Blocked cases" on the Automation tab.
--
-- After 99991796105920 about two dozen geography cases stay open, all in the machine lane and none
-- in "Needs you". They are two kinds of city record (measured 2026-12-01, 24 rows):
--   * region: a placeholder city row (tmp- slug) that is really a state, county or island and holds
--     venues, events or birthplaces (Long Island, Minnesota, Queensland, ...). The linked content
--     often shares one centroid point, so moving it to the nearest town would guess.
--   * non_city: a row audited or archived as not a city that still has links (four German forest
--     areas, Massachusetts, Alabama, Pacific). review_geography_applicability keeps those cases
--     open by design until the links are moved.
--
-- get_admin_review_region_records() returns these with their link counts. It reads only; nothing
-- here writes data or changes how cases are decided. Visible to anyone allowed to read the
-- geography source (admin_review_authorized_source_keys), the same check the worklist uses.

create or replace function public.get_admin_review_region_records()
returns table (
  case_id uuid,
  city_id uuid,
  name text,
  country_code text,
  kind text,
  venues bigint,
  events bigint,
  people bigint
)
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $fn$
  with cs as (
    select w.id as case_id,
           coalesce(g.city_id, (w.item->'meta'->>'entity_id')::uuid, (w.item->>'entity_id')::uuid) as city_id
    from public.admin_review_case_worklist w
    left join public.geo_places g
      on g.id = case when w.item->'meta' ? 'place_id' then (w.item->'meta'->>'place_id')::uuid end
    where 'geography' = any(public.admin_review_authorized_source_keys())
      and w.active and 'geography' = any(w.source_keys) and w.work_stage = 'blocked'
  )
  select cs.case_id, c.id, c.name, co.code,
    case when c.field_provenance->'city_place_audit'->>'status' = 'non_city'
           or c.enrichment_status#>>'{disposition,state}' = 'not_a_city' then 'non_city'
         else 'region' end,
    (select count(*) from public.venues v where v.city_id = c.id and v.duplicate_of_id is null),
    (select count(*) from public.events e where e.city_id = c.id and e.duplicate_of_id is null),
    (select count(*) from public.personalities p where p.city_id = c.id or p.death_city_id = c.id)
  from cs
  join public.cities c on c.id = cs.city_id and c.duplicate_of_id is null
  left join public.countries co on co.id = c.country_id
  where c.slug like 'tmp-%'
     or c.field_provenance->'city_place_audit'->>'status' = 'non_city'
     or c.enrichment_status#>>'{disposition,state}' = 'not_a_city'
  order by 5, 3;
$fn$;

revoke all on function public.get_admin_review_region_records() from public, anon;
grant execute on function public.get_admin_review_region_records() to authenticated;

do $verify$
declare v_src text := regexp_replace(pg_get_functiondef('public.get_admin_review_region_records()'::regprocedure),
  '--[^' || chr(10) || ']*', '', 'g');
begin
  if position('''geography'' = any(public.admin_review_authorized_source_keys())' in v_src) = 0 then
    raise exception 'P1 failed: region records are not gated on the geography source';
  end if;
  if has_function_privilege('anon', 'public.get_admin_review_region_records()', 'EXECUTE') then
    raise exception 'P2 failed: anon can call get_admin_review_region_records';
  end if;
  if position('update ' in lower(v_src)) > 0 or position('insert ' in lower(v_src)) > 0
     or position('delete ' in lower(v_src)) > 0 then
    raise exception 'P3 failed: get_admin_review_region_records writes data';
  end if;
end $verify$;
