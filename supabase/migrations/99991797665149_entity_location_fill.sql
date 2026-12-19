-- Location completeness for events, venues and organizations:
-- latitude/longitude, city, country, timezone, and address where one exists.
--
-- Measured on 2026-12-18 (live rows, duplicate_of_id null):
--   events 94,188: no coords 1,391, no city_id 3,499, no tz 798, no address 44,719
--   venues 105,821 (open): no coords 11,233, no city_id 2,896, no tz 767
--   orgs 8,380: no coords 4,060, no city_id 3,608, no tz 3,548
--
-- Two defects closed here, and one fill path added.
--
-- 1. event_city_link had been AUTO-PAUSED since 2026-12-18 03:06. The new
--    assert_entity_location_consistency trigger raises when a name-matched city
--    sits >500 km from the event's own coordinates, and one such row aborted the
--    whole batch, three nights running. That is the same-name-city defect the
--    trigger exists to stop, so the linker gains guard C: a candidate more than
--    100 km from the event's coordinates is a collision and is blocked (recorded,
--    needs_attention), never linked. Patched from the live definition rather than
--    restated, then the job is re-enabled and rescheduled.
--
-- 2. Most rows with coordinates but no city_id carry a city NAME that has no row
--    in cities (events: 2,414 of 2,528 have no name match; venues: 951 reverse-
--    geocoded names marked no_city_match). Nothing ever created those cities.
--    run_entity_location_fill resolves them through city_resolve_or_create, the
--    one sanctioned door, with the entity's coordinates as evidence: it refuses
--    non-places, Ortsteile, ambiguous neighbours and coordinate/country conflicts.
--    A resolved city more than 50 km from the entity is not linked.
--    Dry run, 300 random events: 287 resolved, 13 refused.
--
-- 3. Timezone: city tz, else the nearest timezone-bearing city in the same
--    country within 250 km (the event_timezone_fill rule, 99.7% agreement), else
--    the country tz for single-zone countries only. Events and organizations also
--    copy coordinates, address and city from their linked venue when missing.
--
-- NOT done, deliberately: no city-centroid coordinates are written to venues or
-- organizations (earlier passes retracted exactly those: centroid_repair,
-- region_centroid_retract), and no venue geocode the strict forward geocoder
-- rejected is overridden. Those rows stay without coordinates.
--
-- Cost: ~1 s per row (city resolver + search/safety triggers), selector ~9 s,
-- so 50 rows every 5 minutes stays well under the 120 s cron ceiling.
--
-- Terminates without a cursor: each attempt stamps a fingerprint of its inputs
-- in enrichment_status.location_fill, and a row is re-selected only when those
-- inputs change. A row whose UPDATE the consistency trigger refuses is parked in
-- entity_location_fill_skip with the reason, so it cannot eat every batch.

create table if not exists public.entity_location_fill_skip (
  tbl text not null,
  id uuid not null,
  reason text,
  at timestamptz not null default now(),
  primary key (tbl, id)
);
alter table public.entity_location_fill_skip enable row level security;
revoke all on public.entity_location_fill_skip from anon, authenticated;

create or replace function public.run_entity_location_fill(p_batch integer default 100)
returns table(processed integer, coords integer, address integer, city integer, country integer, tz integer, parked integer)
language plpgsql
security definer
set search_path to 'public'
as $fn$
#variable_conflict use_column
declare
  r record; o record;
  v_lat numeric; v_lng numeric; v_addr text; v_city uuid; v_country uuid; v_tz text;
  v_ckey text; v_tkey text; v_cres text; c record;
  n_proc int := 0; n_coords int := 0; n_addr int := 0; n_city int := 0; n_country int := 0; n_tz int := 0; n_park int := 0;
  c_multizone constant text[] := array[
    'US','CA','AU','BR','RU','MX','ID','KZ','CD','CL','EC','ES','PT','FR','NZ',
    'MN','CN','GL','KI','PF','UM','AQ','PG','MH','FM','GB','NL','DK','PS'];
begin
  for r in
    with cand as (
      select 'events'::text tbl, e.id, e.city_id, nullif(btrim(e.city),'') city_txt,
             e.latitude::numeric lat, e.longitude::numeric lng, e.country_id, e.state, e.postal_code,
             e.timezone, nullif(btrim(e.address),'') address,
             v.latitude::numeric vlat, v.longitude::numeric vlng, nullif(btrim(v.address),'') vaddr, v.city_id vcity,
             e.enrichment_status es
      from public.events e
      left join public.venues v on v.id = e.venue_id and v.duplicate_of_id is null
      where e.duplicate_of_id is null
        and (e.latitude is null or e.city_id is null or e.timezone is null or nullif(btrim(e.address),'') is null)
      union all
      select 'venues', v.id, v.city_id, nullif(btrim(v.city),''), v.latitude::numeric, v.longitude::numeric,
             v.country_id, v.state, v.postal_code, v.timezone, nullif(btrim(v.address),''),
             null, null, null, null, v.enrichment_status
      from public.venues v
      where v.duplicate_of_id is null and (v.city_id is null or v.timezone is null)
      union all
      select 'organizations', o2.id, o2.city_id, null, o2.latitude::numeric, o2.longitude::numeric,
             o2.country_id, o2.state, o2.postal_code, o2.timezone, nullif(btrim(o2.address),''),
             v.latitude::numeric, v.longitude::numeric, nullif(btrim(v.address),''), v.city_id, o2.enrichment_status
      from public.organizations o2
      left join public.venues v on v.id = o2.primary_venue_id and v.duplicate_of_id is null
      where o2.duplicate_of_id is null
        and (o2.latitude is null or o2.city_id is null or o2.timezone is null or nullif(btrim(o2.address),'') is null)
    )
    select cand.* from cand
    where not exists (select 1 from public.entity_location_fill_skip s where s.tbl = cand.tbl and s.id = cand.id)
      and (
        (cand.lat is null and cand.vlat is not null and cand.vlng is not null)
        or (cand.address is null and cand.vaddr is not null)
        or (cand.city_id is null and cand.vcity is not null)
        or (cand.city_id is null and cand.lat is not null and cand.city_txt is not null and cand.country_id is not null
            and coalesce(cand.es->'location_fill'->>'city_key','') <> md5(cand.city_txt||cand.lat::text||cand.lng::text))
        or (cand.timezone is null and (cand.city_id is not null or cand.lat is not null or cand.country_id is not null)
            and coalesce(cand.es->'location_fill'->>'tz_key','') <> md5(coalesce(cand.city_id::text,'')||coalesce(cand.lat::text,'')||coalesce(cand.country_id::text,'')))
      )
    limit greatest(p_batch, 1)
  loop
    n_proc := n_proc + 1;
    v_cres := null; v_tz := null; v_ckey := null;

    -- From the linked venue.
    v_lat := r.lat; v_lng := r.lng;
    if v_lat is null and r.vlat is not null and r.vlng is not null then v_lat := r.vlat; v_lng := r.vlng; end if;
    v_addr := case when r.address is null then r.vaddr end;
    v_city := coalesce(r.city_id, r.vcity);

    -- City from name + coordinates, through the guarded resolver.
    if v_city is null and v_lat is not null and r.city_txt is not null and r.country_id is not null then
      v_ckey := md5(r.city_txt||v_lat::text||v_lng::text);
      begin
        select * into o from public.city_resolve_or_create(
          r.city_txt, r.country_id, null, r.state, v_lat, v_lng, null, 'location-fill', r.id::text,
          true, 'system', rtrim(r.tbl, 's'), r.id, r.postal_code);
        v_cres := coalesce(o.action,'null')||':'||coalesce(o.reason, o.match_type, '');
        if o.city_id is not null then
          select latitude, longitude into c from public.cities where id = o.city_id;
          if c.latitude is not null and c.longitude is not null
             and public.haversine_m(v_lat, v_lng, c.latitude, c.longitude) > 50000 then
            v_cres := v_cres || ':far';
          else
            v_city := o.city_id;
          end if;
        end if;
      exception when others then
        v_cres := 'error:' || left(sqlerrm, 120);
      end;
    end if;

    v_country := coalesce(r.country_id, (select country_id from public.cities where id = v_city));

    -- Timezone.
    if r.timezone is null then
      v_tz := (select timezone from public.cities where id = v_city);
      if v_tz is null and v_lat is not null and v_country is not null then
        select ci.timezone into v_tz from public.cities ci
        where ci.duplicate_of_id is null and ci.country_id = v_country and ci.timezone is not null
          and ci.latitude is not null and ci.longitude is not null
          and extensions.st_dwithin(
                extensions.st_setsrid(extensions.st_makepoint(v_lng::float8, v_lat::float8), 4326)::extensions.geography,
                extensions.st_setsrid(extensions.st_makepoint(ci.longitude::float8, ci.latitude::float8), 4326)::extensions.geography,
                250000)
        order by extensions.st_distance(
                extensions.st_setsrid(extensions.st_makepoint(v_lng::float8, v_lat::float8), 4326)::extensions.geography,
                extensions.st_setsrid(extensions.st_makepoint(ci.longitude::float8, ci.latitude::float8), 4326)::extensions.geography)
        limit 1;
      end if;
      if v_tz is null and v_country is not null then
        select nullif(btrim(co.timezone),'') into v_tz from public.countries co
        where co.id = v_country and not (co.code = any (c_multizone));
      end if;
    end if;
    v_tkey := md5(coalesce(v_city::text,'')||coalesce(v_lat::text,'')||coalesce(v_country::text,''));

    begin
      execute format($u$
        update public.%I set
          latitude    = coalesce(latitude, $1),
          longitude   = case when latitude is null then $2 else longitude end,
          address     = case when nullif(btrim(address),'') is null and $3 is not null then $3 else address end,
          city_id     = coalesce(city_id, $4),
          country_id  = coalesce(country_id, $5),
          timezone    = coalesce(timezone, $6),
          enrichment_status = coalesce(enrichment_status, '{}'::jsonb) || jsonb_build_object('location_fill',
            jsonb_build_object('at', now(), 'city_key', $7, 'city_result', $8, 'tz_key', $9))
        where id = $10$u$, r.tbl)
      using v_lat, v_lng, v_addr, v_city, v_country, v_tz,
            coalesce(v_ckey, r.es->'location_fill'->>'city_key'), v_cres, v_tkey, r.id;
      if r.lat is null and v_lat is not null then n_coords := n_coords + 1; end if;
      if v_addr is not null then n_addr := n_addr + 1; end if;
      if r.city_id is null and v_city is not null then n_city := n_city + 1; end if;
      if r.country_id is null and v_country is not null then n_country := n_country + 1; end if;
      if r.timezone is null and v_tz is not null then n_tz := n_tz + 1; end if;
    exception when others then
      insert into public.entity_location_fill_skip (tbl, id, reason) values (r.tbl, r.id, left(sqlerrm, 300))
      on conflict (tbl, id) do update set reason = excluded.reason, at = now();
      n_park := n_park + 1;
    end;
  end loop;

  processed := n_proc; coords := n_coords; address := n_addr; city := n_city;
  country := n_country; tz := n_tz; parked := n_park;
  return next;
end;
$fn$;

revoke all on function public.run_entity_location_fill(integer) from public, anon, authenticated;
grant execute on function public.run_entity_location_fill(integer) to service_role;

-- Guard C on run_event_city_link: a name-matched city far from the event's own
-- coordinates is a same-name collision. Patched exactly once from the live body.
do $patch$
declare
  v_def text := pg_get_functiondef('public.run_event_city_link(integer, boolean)'::regprocedure);
  v_from text := E'    if v_block then\n      v_city := null;';
  v_to text := E'    -- Guard C: the event''s own coordinates must agree with the candidate.\n'
            || E'    if v_city is not null and not v_block then\n'
            || E'      if exists (select 1 from public.events e2 join public.cities c2 on c2.id = v_city\n'
            || E'                 where e2.id = r.id and e2.latitude is not null and c2.latitude is not null\n'
            || E'                   and public.haversine_m(e2.latitude::numeric, e2.longitude::numeric, c2.latitude::numeric, c2.longitude::numeric) > 100000) then\n'
            || E'        v_block := true;\n'
            || E'      end if;\n'
            || E'    end if;\n\n'
            || v_from;
begin
  if position('c2.longitude::numeric) > 100000' in v_def) > 0 then
    raise notice 'run_event_city_link already carries guard C';
  elsif (length(v_def) - length(replace(v_def, v_from, ''))) / length(v_from) <> 1 then
    raise exception 'run_event_city_link: patch anchor not found exactly once';
  else
    execute replace(v_def, v_from, v_to);
  end if;
end $patch$;

-- Re-enable the linker and schedule both jobs.
update public.admin_automations
   set enabled = true, consecutive_failures = 0, updated_at = now()
 where slug = 'event_city_link';

do $sched$
begin
  if not exists (select 1 from cron.job where jobname = 'event_city_link') then
    perform cron.schedule('event_city_link', '5 3 * * *', $c$SELECT public.run_event_city_link(500)$c$);
  end if;
  perform cron.schedule('entity_location_fill', '*/5 * * * *', $c$SELECT public.run_entity_location_fill(50)$c$);
end $sched$;

insert into public.admin_automations (slug, name, description, managed_by, enabled, trigger, conditions, action, schedule)
values ('entity_location_fill', 'entity_location_fill',
  'Fills coordinates, address, city, country and timezone on events, venues and organizations from their linked venue, the guarded city resolver and nearby timezone-bearing cities. Never writes city-centroid coordinates.',
  'system', true, '{"type":"schedule"}'::jsonb, '[]'::jsonb,
  '{"type":"cron","command":"SELECT public.run_entity_location_fill(50)","jobname":"entity_location_fill"}'::jsonb,
  '*/5 * * * *')
on conflict (slug) do update set
  enabled = excluded.enabled, action = excluded.action, schedule = excluded.schedule,
  description = excluded.description, updated_at = now();

do $verify$
begin
  if position('c2.longitude::numeric) > 100000' in regexp_replace(pg_get_functiondef('public.run_event_city_link(integer, boolean)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'P1 failed: run_event_city_link lacks guard C';
  end if;
  if not exists (select 1 from cron.job where jobname = 'entity_location_fill') then
    raise exception 'P2 failed: entity_location_fill not scheduled';
  end if;
  if has_function_privilege('anon', 'public.run_entity_location_fill(integer)', 'execute') then
    raise exception 'P3 failed: anon can execute run_entity_location_fill';
  end if;
end $verify$;
