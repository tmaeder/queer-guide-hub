-- Overlay visibility changes on the cached directory until the next full build.
create table api_private.cities_directory_changes (
  city_id uuid primary key,
  change_id uuid not null default gen_random_uuid()
);
alter table api_private.cities_directory_changes enable row level security;
revoke all on table api_private.cities_directory_changes from public, anon, authenticated;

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
    from public.cities c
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
      and c.duplicate_of_id is null
      and c.slug is not null
      and c.slug not like 'tmp-%'
      and c.latitude is not null
      and c.longitude is not null
      and c.seo_indexable is true
      -- `not in` would swallow NULLs; shell_status is NOT NULL on every row.
      and c.shell_status not in ('ghost', 'merged')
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

revoke all on function api_private.cities_directory_compute_for_ids(uuid[]) from public, anon, authenticated;

create or replace function api_private.cities_directory_compute()
returns jsonb
language sql stable
set search_path = ''
as $function$
  select api_private.cities_directory_compute_for_ids(null);
$function$;

create or replace function api_private.cities_directory_refresh()
returns void
language sql
set search_path = ''
as $function$
  with pending as materialized (
    select city_id, change_id from api_private.cities_directory_changes
  ), refreshed as (
    insert into api_private.cities_directory_snapshot as s (id, payload, refreshed_at)
    values (true, api_private.cities_directory_compute(), now())
    on conflict (id) do update
      set payload = case
                      when (s.payload - 'generated_at') is distinct from (excluded.payload - 'generated_at')
                      then excluded.payload
                      else s.payload
                    end,
          refreshed_at = excluded.refreshed_at
    returning id
  )
  -- The rebuild and cleanup share a snapshot. A concurrently newer change survives.
  delete from api_private.cities_directory_changes d
  using pending, refreshed
  where d.city_id = pending.city_id and d.change_id = pending.change_id;
$function$;

create or replace function api_private.cities_directory()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $function$
declare
  cached jsonb;
  delta jsonb;
  changed_ids uuid[];
  country_offset int;
  country_col int;
  id_col int;
  venue_col int;
  population_col int;
  name_col int;
  rows jsonb;
begin
  select s.payload || jsonb_build_object('refreshed_at', s.refreshed_at)
  into cached
  from api_private.cities_directory_snapshot s where s.id;

  if cached is null then
    return api_private.cities_directory_compute();
  end if;

  select array_agg(city_id) into changed_ids from api_private.cities_directory_changes;
  if changed_ids is null then
    return cached;
  end if;

  delta := api_private.cities_directory_compute_for_ids(changed_ids);
  country_offset := jsonb_array_length(cached->'countries');
  select max(i - 1) filter (where col = 'country'),
         max(i - 1) filter (where col = 'id'),
         max(i - 1) filter (where col = 'venue_count'),
         max(i - 1) filter (where col = 'population'),
         max(i - 1) filter (where col = 'name')
  into country_col, id_col, venue_col, population_col, name_col
  from jsonb_array_elements_text(cached->'cols') with ordinality as cols(col, i);

  if cached->'cols' is distinct from delta->'cols' then
    return api_private.cities_directory_compute();
  end if;

  select coalesce(jsonb_agg(city order by (city->>venue_col)::int desc,
                           (city->>population_col)::bigint desc nulls last,
                           city->>name_col), '[]'::jsonb)
  into rows
  from (
    select city
    from jsonb_array_elements(cached->'rows') as base(city)
    where (city->>id_col)::uuid <> all(changed_ids)
    union all
    select case
             when city->>country_col is null then city
             else jsonb_set(city, array[country_col::text],
                            to_jsonb((city->>country_col)::int + country_offset))
           end
    from jsonb_array_elements(delta->'rows') as changed(city)
  ) as visible;

  return cached || jsonb_build_object(
    'rows', rows,
    'countries', (cached->'countries') || (delta->'countries')
  );
end
$function$;

create or replace function api_private.record_city_directory_change()
returns trigger
language plpgsql security definer
set search_path = ''
as $function$
begin
  insert into api_private.cities_directory_changes (city_id) values (new.id)
  on conflict (city_id) do update set change_id = excluded.change_id;

  if current_setting('app.cities_directory_notified', true) is distinct from '1' then
    perform set_config('app.cities_directory_notified', '1', true);
    perform realtime.send('{}'::jsonb, 'directory_changed', 'cities-directory', false);
  end if;
  return null;
end
$function$;

revoke all on function api_private.record_city_directory_change() from public, anon, authenticated;

create trigger record_city_directory_change
after update of seo_indexable, shell_status, duplicate_of_id, slug, latitude, longitude on public.cities
for each row when (
  (old.seo_indexable is true and old.duplicate_of_id is null and old.shell_status not in ('ghost', 'merged')
   and old.slug is not null and old.slug not like 'tmp-%' and old.latitude is not null and old.longitude is not null)
  is distinct from
  (new.seo_indexable is true and new.duplicate_of_id is null and new.shell_status not in ('ghost', 'merged')
   and new.slug is not null and new.slug not like 'tmp-%' and new.latitude is not null and new.longitude is not null)
)
execute function api_private.record_city_directory_change();

-- Reconcile membership changes recorded before the trigger was installed.
with cached as (
  select (city->>0)::uuid as id
  from api_private.cities_directory_snapshot s
  cross join lateral jsonb_array_elements(s.payload->'rows') as rows(city)
  where s.id
), live as (
  select c.id from public.cities c
  where c.seo_indexable is true and c.duplicate_of_id is null and c.shell_status not in ('ghost', 'merged')
    and c.slug is not null and c.slug not like 'tmp-%' and c.latitude is not null and c.longitude is not null
)
insert into api_private.cities_directory_changes (city_id)
select coalesce(live.id, cached.id)
from live full join cached using (id)
where live.id is null or cached.id is null
on conflict (city_id) do nothing;
;
