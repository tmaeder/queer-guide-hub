-- Directory inclusion follows linked content, independently of SEO or map coordinates.
create table api_private.cities_directory_members (
  city_id uuid primary key,
  listed boolean not null
);
alter table api_private.cities_directory_members enable row level security;
revoke all on table api_private.cities_directory_members from public, anon, authenticated;

create function api_private.cities_eligible_for_directory(p_city_ids uuid[])
returns setof uuid
language sql stable
set search_path = ''
as $function$
  select c.id
  from public.cities c
  where c.id = any(p_city_ids)
    and c.duplicate_of_id is null
    and c.slug is not null
    and c.shell_status not in ('ghost', 'merged')
    and coalesce(c.enrichment_status #>> '{disposition,state}', '') <> 'not_a_city'
    and (
      exists (select from public.events e where e.city_id = c.id offset 0)
      or exists (select from public.venues v where v.city_id = c.id offset 0)
      or exists (select from public.organizations o where o.city_id = c.id offset 0)
    );
$function$;

revoke all on function api_private.cities_eligible_for_directory(uuid[]) from public, anon, authenticated;

create function api_private.sync_cities_directory_members(p_city_ids uuid[])
returns void
language plpgsql
set search_path = ''
as $function$
begin
  -- City writes and the content lifecycle share an ordered city row lock.
  perform id from public.cities where id = any(p_city_ids)
  order by id for no key update;

  with eligible as materialized (
    select id from api_private.cities_eligible_for_directory(p_city_ids) as cities(id)
  ), changed as (
    insert into api_private.cities_directory_members as m (city_id, listed)
    select ids.city_id, eligible.id is not null
    from unnest(p_city_ids) as ids(city_id)
    left join eligible on eligible.id = ids.city_id
    left join api_private.cities_directory_members current_membership on current_membership.city_id = ids.city_id
    where current_membership.listed is distinct from (eligible.id is not null)
    on conflict (city_id) do update set listed = excluded.listed
    where m.listed is distinct from excluded.listed
    returning city_id
  )
  insert into api_private.cities_directory_changes (city_id)
  select city_id from changed
  on conflict (city_id) do update set change_id = excluded.change_id;

  if found and current_setting('app.cities_directory_notified', true) is distinct from '1' then
    perform set_config('app.cities_directory_notified', '1', true);
    perform realtime.send('{}'::jsonb, 'directory_changed', 'cities-directory', false);
  end if;
end
$function$;

revoke all on function api_private.sync_cities_directory_members(uuid[]) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION api_private.sync_city_visibility_from_content()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  city_ids uuid[];
  changed_city record;
begin
  if tg_op = 'INSERT' then
    select array_agg(distinct city_id) into city_ids
    from new_content where city_id is not null;
  elsif tg_op = 'DELETE' then
    select array_agg(distinct city_id) into city_ids
    from old_content where city_id is not null;
  else
    select array_agg(city_id) into city_ids
    from (
      select city_id
      from (
        select city_id, 1 as delta from new_content where city_id is not null
        union all
        select city_id, -1 from old_content where city_id is not null
      ) as links
      group by city_id
      having sum(delta) <> 0
    ) as changed_links;
  end if;

  if city_ids is null then
    return null;
  end if;

  -- Serialize changes to the same city across all three source tables.
  -- Read content in a separate statement after any concurrent writer commits.
  perform c.id from public.cities c
  where c.id = any(city_ids)
    and c.duplicate_of_id is null
    and c.shell_status <> 'merged'
    and coalesce(c.enrichment_status #>> '{disposition,state}', '') <> 'not_a_city'
  order by c.id
  for no key update;

  for changed_city in
    with content as materialized (
      -- Keep each check an indexed probe for the affected city.
      select c.id, c.slug, c.shell_status, c.seo_indexable, c.description,
        exists (select 1 from public.events e where e.city_id = c.id offset 0)
        or exists (select 1 from public.venues v where v.city_id = c.id offset 0)
        or exists (select 1 from public.organizations o where o.city_id = c.id offset 0) as has_content
      from public.cities c
      where c.id = any(city_ids)
        and c.duplicate_of_id is null
        and c.shell_status <> 'merged'
        and coalesce(c.enrichment_status #>> '{disposition,state}', '') <> 'not_a_city'
    )
    update public.cities c
    set shell_status = case
          when not content.has_content then 'ghost'
          when content.slug like 'tmp-%' then 'placeholder'
          else 'real'
        end,
        seo_indexable = case
          when not content.has_content then false
          when content.slug like 'tmp-%' then content.seo_indexable
          when (content.description is null or btrim(content.description) = '')
            and (select count(*) from (
              select 1 from public.venues v
              where v.city_id = c.id and v.duplicate_of_id is null
              union all
              select 1 from public.events e
              where e.city_id = c.id and e.duplicate_of_id is null
              limit 5
            ) as listings) < 5 then false
          else true
        end
    from content
    where c.id = content.id
      and (
        (content.shell_status = 'ghost') = content.has_content
        or (content.shell_status = 'ghost' and content.seo_indexable)
      )
    returning c.id, c.shell_status
  loop
    if changed_city.shell_status = 'ghost' then
      delete from public.search_documents
      where entity_type = 'city' and entity_id = changed_city.id;
    else
      perform public.search_documents_index_cities(changed_city.id);
    end if;
  end loop;

  perform api_private.sync_cities_directory_members(city_ids);
  return null;
end
$function$;


create or replace function api_private.record_city_directory_change()
returns trigger
language plpgsql security definer
set search_path = ''
as $function$
begin
  perform api_private.sync_cities_directory_members(array[coalesce(new.id, old.id)]);
  return null;
end
$function$;

create or replace trigger record_city_directory_change
after update of shell_status, duplicate_of_id, slug, enrichment_status on public.cities
for each row when (
  old.shell_status is distinct from new.shell_status
  or old.duplicate_of_id is distinct from new.duplicate_of_id
  or (old.slug is null) is distinct from (new.slug is null)
  or (old.enrichment_status #>> '{disposition,state}') is distinct from
     (new.enrichment_status #>> '{disposition,state}')
)
execute function api_private.record_city_directory_change();

create trigger record_city_directory_insert_or_delete
after insert or delete on public.cities
for each row execute function api_private.record_city_directory_change();

CREATE OR REPLACE FUNCTION api_private.cities_directory_compute_for_ids(p_city_ids uuid[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with vc as (
    -- Index-only scan on idx_venues_city_id_approved; see 99991792214562 for the two
    -- measured visibility-map bounds and why the degraded one is still a win.
    select v.city_id, count(*)::int as n
    from public.venues v
    where v.review_status = 'approved'
      and v.city_id is not null
      and (p_city_ids is null or v.city_id = any(p_city_ids))
    group by v.city_id
  ),
  -- Upcoming only. The events corpus is ~99% past (36.5k rows scraped from the
  -- Wayback Machine), so a lifetime count would say nothing about whether there is
  -- anything to go to.
  ec as (
    select e.city_id, count(*)::int as n
    from public.events e
    where e.city_id is not null
      and (p_city_ids is null or e.city_id = any(p_city_ids))
      and e.start_date >= now() - interval '1 day'
    group by e.city_id
  ),
  qv as (
    select q.city_id, count(*)::int as n
    from public.queer_villages q
    where q.city_id is not null
      and (p_city_ids is null or q.city_id = any(p_city_ids))
    group by q.city_id
  ),
  -- The high-risk COUNTRY set, resolved once (67 of 250 countries). Must stay
  -- `materialized` — see the header.
  hr as materialized (
    select cp.place_id as country_id
    from public.geo_country_profiles cp
    where (cp.lgbti_criminalization->>'legal') = 'false'
       or public.death_penalty_risk(cp.lgbti_criminalization) <> 'none'
  ),
  -- `materialized` because `ctry` and the row build both read it; without it this
  -- whole join runs twice.
  rows as materialized (
    select
      c.id,
      c.slug,
      c.name,
      c.name_en,
      c.name_de,
      c.region_name,
      c.population,
      c.latitude,
      c.longitude,
      c.is_capital,
      nullif(c.is_regional_capital, false) as is_regional_capital,
      c.capital_of_region,
      c.editorial_hook,
      co.id            as country_id,
      co.name          as country_name,
      co.slug          as country_slug,
      co.equality_score,
      cont.code        as continent_code,
      cont.name        as continent_name,
      coalesce(vc.n, 0) as venue_count,
      coalesce(ec.n, 0) as upcoming_event_count,
      coalesce(qv.n, 0) as village_count,
      -- Resolved here, not in the client, so the card cannot disagree with the RLS
      -- predicate that decides whether that city's venues are gated at all. A LEFT JOIN
      -- rather than a per-row EXISTS; `is not null` keeps it strictly boolean, which
      -- `in (select ...)` would not.
      (hr.country_id is not null) as high_risk
    from api_private.cities_directory_members m
    join public.cities c on c.id = m.city_id and m.listed
    left join public.countries  co   on co.id   = c.country_id
    left join public.continents cont on cont.id = co.continent_id
    left join vc on vc.city_id = c.id
    left join ec on ec.city_id = c.id
    left join qv on qv.city_id = c.id
    -- Inlined from location_is_high_risk(); the coalesce is that function's own
    -- geo_places fallback, kept verbatim.
    left join hr on hr.country_id = coalesce(
      c.country_id,
      (select gp.country_id from public.geo_places gp
        where gp.id = c.id and gp.place_type = 'city')
    )
    where (p_city_ids is null or c.id = any(p_city_ids))
  ),
  -- 212 distinct tuples, which is the whole point: they were being repeated 16,206
  -- times for 2,673 kB. Objects rather than tuples here — at 212 rows the key names
  -- cost ~17 kB and buy a self-describing lookup.
  ctry as (
    select
      row_number() over (order by country_slug nulls last) - 1 as ix,
      country_id, country_name, country_slug, equality_score,
      continent_code, continent_name
    from rows
    where country_id is not null
    group by country_id, country_name, country_slug, equality_score,
             continent_code, continent_name
  )
  select jsonb_build_object(
    -- When this payload was built. Freshness of the cached copy is watched from
    -- check-pipeline-health.mjs, the only reader that can see it from outside.
    'generated_at', now(),
    'countries', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id',             k.country_id,
               'name',           k.country_name,
               'slug',           k.country_slug,
               'equality_score', k.equality_score,
               'continent_code', k.continent_code,
               'continent_name', k.continent_name
             ) order by k.ix)
      from ctry k), '[]'::jsonb),
    -- Shipped WITH the data so the client decodes by name. See the header: a hardcoded
    -- column order fails silently on an insert.
    'cols', jsonb_build_array(
      'id', 'slug', 'name', 'name_en', 'name_de', 'region_name', 'population',
      'latitude', 'longitude', 'is_capital', 'is_regional_capital', 'capital_of_region',
      'editorial_hook', 'venue_count', 'upcoming_event_count', 'village_count',
      'high_risk', 'country'),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_array(
               r.id, r.slug, r.name, r.name_en, r.name_de, r.region_name, r.population,
               r.latitude, r.longitude, r.is_capital, r.is_regional_capital,
               r.capital_of_region, r.editorial_hook, r.venue_count,
               r.upcoming_event_count, r.village_count, r.high_risk, k.ix)
             -- Explicit on the aggregate, not inherited: the maps script pins the
             -- first-listed city per country.
             order by r.venue_count desc, r.population desc nulls last, r.name asc)
      from rows r
      left join ctry k on k.country_id = r.country_id), '[]'::jsonb)
  );
$function$;


alter table api_private.cities_directory_snapshot
add column membership_seeded boolean not null default false;

create or replace function api_private.cities_directory_refresh()
returns void
language plpgsql
set search_path = ''
as $function$
begin
  if not exists (select from api_private.cities_directory_snapshot where id and membership_seeded) then
    -- Content writes already maintain membership. Preserve their newer decisions
    -- if they overlap the initial backfill, including rows marked unlisted.
    insert into api_private.cities_directory_members (city_id, listed)
    select c.id, true
    from public.cities c
    join (
      select city_id from public.events where city_id is not null group by city_id
      union
      select city_id from public.venues where city_id is not null group by city_id
      union
      select city_id from public.organizations where city_id is not null group by city_id
    ) content on content.city_id = c.id
    where c.duplicate_of_id is null and c.slug is not null
      and c.shell_status not in ('ghost', 'merged')
      and coalesce(c.enrichment_status #>> '{disposition,state}', '') <> 'not_a_city'
    on conflict (city_id) do nothing;
  end if;

  with pending as materialized (
    select city_id, change_id from api_private.cities_directory_changes
  ), refreshed as (
    insert into api_private.cities_directory_snapshot as s (id, payload, refreshed_at, membership_seeded)
    values (true, api_private.cities_directory_compute(), now(), true)
    on conflict (id) do update
      set payload = case
                      when (s.payload - 'generated_at') is distinct from (excluded.payload - 'generated_at')
                      then excluded.payload
                      else s.payload
                    end,
          refreshed_at = excluded.refreshed_at,
          membership_seeded = true
    returning id
  )
  -- The rebuild and cleanup share a snapshot. A concurrently newer change survives.
  delete from api_private.cities_directory_changes d
  using pending, refreshed
  where d.city_id = pending.city_id and d.change_id = pending.change_id;
end
$function$;
