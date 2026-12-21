-- run_entity_location_fill: resolve a city from TEXT when the row has no
-- coordinates.
--
-- Measured 2026-12-21 (live events, duplicate_of_id null): 1,243 have no city_id.
-- 536 are multi-country tours (trips-tours, country only) and correctly have no
-- city. ~430 carry a city name but no coordinates and no venue, and NOTHING
-- could place them:
--   * trg_event_geocode returns early when latitude, longitude and venue_id are
--     all null (and its reverse geocode uses public Nominatim, 403 since 09-24);
--   * run_entity_location_fill's city arm requires coordinates;
--   * run_event_city_link matches lower(cities.name) only, so 'Zürich' misses
--     Zurich (name_local) and 'Genf' misses Geneva (alias), and it visits once.
--
-- city_resolve_or_create already matches by canonical key and alias without
-- coordinates (probed: Zürich -> canonical_key 0.99, Genf -> alias 0.95,
-- Ansbach DE -> canonical_key). So the new arm calls it with NULL coordinates
-- and accepts ONLY action = 'matched'. Venues take the same arm (they carry
-- city text too).
--
-- Country: the row's own country_id. If it has none, a source that is known to
-- publish a fixed set of countries supplies a CANDIDATE set, and a country is
-- taken only when exactly ONE of those countries holds a live city with that
-- name or alias. That is a second signal, not a guess: display-magazin covers
-- CH/DE/AT/FR/IT/LI and its producer deliberately leaves country null, so a
-- 'Baden' present in two of them resolves nothing. The country written is the
-- matched city's own country.
--
-- The resolver is called with p_allow_create = false: a text-only row never
-- mints a city (the dry run with true created coordinate-less rows that later
-- rows then matched). A match is linked only when text_city_region_ok holds.
--
-- Visit-once per input: enrichment_status.location_fill.text_key =
-- md5(city text || country used), so a row is retried only when its text or
-- country changes.

-- A city matched by NAME ALONE is trusted only with a second signal, because
-- cities holds one row per (name, country) and cannot represent a same-name
-- twin (Hammond LA vs Hammond IN). With a state, the state must resolve
-- through geo_subdivisions to the city's own region_code (or its parent).
-- name_keys hold spaces where city_name_key keeps hyphens ('sachsen anhalt'
-- vs 'sachsen-anhalt'), hence the translate().
-- Without one, only countries where same-name towns are rare are accepted.
-- ponytail: hardcoded namesake-prone country list; move to a countries column
-- if it ever needs editing.
create or replace function public.text_city_region_ok(p_city_id uuid, p_state text)
returns boolean
language sql stable
set search_path to 'public'
as $f$
  with c as (
    select ci.region_code, co.code cc
    from public.cities ci join public.countries co on co.id = ci.country_id
    where ci.id = p_city_id
  ), s as (
    select g.code, g.parent_code from public.geo_subdivisions g, c
    where nullif(btrim(p_state), '') is not null and g.country_code = c.cc
      and (upper(btrim(p_state)) = split_part(g.code, '-', 2)
           or upper(btrim(p_state)) = g.code
           or translate(public.city_name_key(p_state), '-', ' ') = any (g.name_keys))
  )
  select case
    when nullif(btrim(p_state), '') is null
      then (select not (cc = any (array['US','CA','AU','BR','MX','AR','IN','RU','CN','DE','ES','IT','FR','GB'])) from c)
    else exists (select 1 from s, c where c.region_code is not null
                   and (c.region_code = s.code or c.region_code = s.parent_code
                        or exists (select 1 from public.geo_subdivisions g2 where g2.code = c.region_code and g2.parent_code = s.code)))
  end
$f$;

revoke all on function public.text_city_region_ok(uuid, text) from public, anon, authenticated;
grant execute on function public.text_city_region_ok(uuid, text) to service_role;

create or replace function public.run_entity_location_fill(p_batch integer default 100)
 returns table(processed integer, coords integer, address integer, city integer, country integer, tz integer, parked integer)
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
#variable_conflict use_column
declare
  r record; o record;
  v_lat numeric; v_lng numeric; v_addr text; v_city uuid; v_country uuid; v_tz text;
  v_ckey text; v_tkey text; v_cres text; v_xkey text; v_xcountry uuid; c record;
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
             e.enrichment_status es, e.data_source src
      from public.events e
      left join public.venues v on v.id = e.venue_id and v.duplicate_of_id is null
      where e.duplicate_of_id is null
        and (e.latitude is null or e.city_id is null or e.timezone is null or nullif(btrim(e.address),'') is null)
      union all
      select 'venues', v.id, v.city_id, nullif(btrim(v.city),''), v.latitude::numeric, v.longitude::numeric,
             v.country_id, v.state, v.postal_code, v.timezone, nullif(btrim(v.address),''),
             null, null, null, null, v.enrichment_status, null
      from public.venues v
      where v.duplicate_of_id is null and (v.city_id is null or v.timezone is null)
      union all
      select 'organizations', o2.id, o2.city_id, null, o2.latitude::numeric, o2.longitude::numeric,
             o2.country_id, o2.state, o2.postal_code, o2.timezone, nullif(btrim(o2.address),''),
             v.latitude::numeric, v.longitude::numeric, nullif(btrim(v.address),''), v.city_id, o2.enrichment_status, null
      from public.organizations o2
      left join public.venues v on v.id = o2.primary_venue_id and v.duplicate_of_id is null
      where o2.duplicate_of_id is null
        and (o2.latitude is null or o2.city_id is null or o2.timezone is null or nullif(btrim(o2.address),'') is null)
    ),
    cand2 as (
      select cand.*,
        coalesce(cand.country_id, (
          select min(ci.country_id::text)::uuid from public.cities ci
          join public.countries co on co.id = ci.country_id
          where cand.country_id is null and cand.city_txt is not null
            and co.code = any (case cand.src when 'display-magazin' then array['CH','DE','AT','FR','IT','LI'] end)
            and ci.duplicate_of_id is null and coalesce(ci.shell_status::text,'real') not in ('ghost','merged')
            and (ci.canonical_key = public.city_name_key(cand.city_txt)
                 or exists (select 1 from public.city_aliases a where a.city_id = ci.id and a.alias_key = public.city_name_key(cand.city_txt)))
          having count(distinct ci.country_id) = 1)) text_country
      from cand
    )
    select cand2.* from cand2
    where not exists (select 1 from public.entity_location_fill_skip s where s.tbl = cand2.tbl and s.id = cand2.id)
      and (
        (cand2.lat is null and cand2.vlat is not null and cand2.vlng is not null)
        or (cand2.address is null and cand2.vaddr is not null)
        or (cand2.city_id is null and cand2.vcity is not null)
        or (cand2.city_id is null and cand2.lat is not null and cand2.city_txt is not null and cand2.country_id is not null
            and coalesce(cand2.es->'location_fill'->>'city_key','') <> md5(cand2.city_txt||cand2.lat::text||cand2.lng::text))
        or (cand2.city_id is null and cand2.lat is null and cand2.vlat is null and cand2.vcity is null
            and cand2.city_txt is not null and cand2.text_country is not null
            and coalesce(cand2.es->'location_fill'->>'text_key','') <> md5(cand2.city_txt||cand2.text_country::text))
        or (cand2.timezone is null and (cand2.city_id is not null or cand2.lat is not null or cand2.country_id is not null)
            and coalesce(cand2.es->'location_fill'->>'tz_key','') <> md5(coalesce(cand2.city_id::text,'')||coalesce(cand2.lat::text,'')||coalesce(cand2.country_id::text,'')))
      )
    limit greatest(p_batch, 1)
  loop
    n_proc := n_proc + 1;
    v_cres := null; v_tz := null; v_ckey := null; v_xkey := null;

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

    -- City from name alone (no coordinates anywhere): match an existing city only.
    if v_city is null and v_lat is null and r.city_txt is not null and r.text_country is not null then
      v_xkey := md5(r.city_txt||r.text_country::text);
      begin
        select * into o from public.city_resolve_or_create(
          r.city_txt, r.text_country, null, r.state, null, null, null, 'location-fill', r.id::text,
          false, 'system', rtrim(r.tbl, 's'), r.id, r.postal_code);
        v_cres := 'text:'||coalesce(o.action,'null')||':'||coalesce(o.reason, o.match_type, '');
        if o.action = 'matched' and o.city_id is not null then
          if public.text_city_region_ok(o.city_id, r.state) then
            v_city := o.city_id;
          else
            v_cres := v_cres || ':region_unconfirmed';
          end if;
        end if;
      exception when others then
        v_cres := 'text:error:' || left(sqlerrm, 120);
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
            jsonb_build_object('at', now(), 'city_key', $7, 'city_result', $8, 'tz_key', $9, 'text_key', $11))
        where id = $10$u$, r.tbl)
      using v_lat, v_lng, v_addr, v_city, v_country, v_tz,
            coalesce(v_ckey, r.es->'location_fill'->>'city_key'), v_cres, v_tkey, r.id,
            coalesce(v_xkey, r.es->'location_fill'->>'text_key');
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
$function$;

revoke all on function public.run_entity_location_fill(integer) from public, anon, authenticated;
grant execute on function public.run_entity_location_fill(integer) to service_role;

do $verify$
declare v_src text := regexp_replace(pg_get_functiondef('public.run_entity_location_fill(integer)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
begin
  if position('text_key' in v_src) = 0 or position($q$o.action = 'matched'$q$ in v_src) = 0 then
    raise exception 'P1 failed: text-only arm missing from run_entity_location_fill';
  end if;
  if position('pg_try_advisory_xact_lock' in (select command from cron.job where jobname = 'entity_location_fill')) = 0 then
    raise notice 'entity_location_fill cron is not on the locked */2 command';
  end if;
end $verify$;
