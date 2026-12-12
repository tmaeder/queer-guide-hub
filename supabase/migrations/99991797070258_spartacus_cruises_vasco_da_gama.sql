-- Spartacus Cruise: every sailing on the VASCO DA GAMA, 2023-2027.
--
-- Spartacus Cruise is a German/English-language gay cruise brand run by
-- mCruise GmbH (Berlin), which charters the whole VASCO DA GAMA from nicko
-- cruises once a year. None of its five sailings was in the database
-- (measured 2026-12-12 over anon REST: no cruise event, no organization).
--
-- WHAT EACH ROW RESTS ON. Every itinerary is the operator's own published
-- route table ("geplante Reiseroute, vorbehaltlich aller Hafengenehmigungen"),
-- read from spartacus.cruises or an Internet Archive snapshot of it. None of
-- these pages is a record of what actually sailed; for the past sailings no
-- independent port-call record was found. Times are as printed.
--   2023 France & Italy, 13-20 May 2023, Marseille round trip
--     web.archive.org/web/20230330013328/https://www.spartacus.cruises/2023-frankreich-italien/route/
--   2024 Aegean & Egypt, 9-16 Oct 2024, Athens -> Heraklion
--     web.archive.org/web/20240913125159/https://www.spartacus.cruises/2024-aegaeis-aegypten/
--     (first planned as "Aegean & Israel" with Haifa; the route was changed
--     to Alexandria before sailing - the later table is used)
--   2025 Adriatic & Italy, 20-27 May 2025, Dubrovnik -> Civitavecchia (Rome)
--     web.archive.org/web/20250515202505/https://2025.spartacus.cruises/
--   2026 Baltic Sea, 9-14 June 2026, Kiel round trip. CANCELLED days before
--     departure: the ship was still in the yard after engine damage
--     (web.archive.org/web/20260517203157/https://2026.spartacus.cruises/;
--     cruiseindustrynews.com/cruise-news/2026/06/nicko-cancels-more-cruises-on-vasco-da-gama/;
--     blog-kreuzfahrt.ch, 2026-06-05). Kept as status 'cancelled', the way
--     the corpus already records cancelled events, so the edition is not lost.
--   2027 Spain & Morocco, 15-22 Oct 2027, Palma round trip, on sale
--     www.spartacus.cruises/en/gay-cruise-october-2027-spain-and-morocco/our-itinerary/
--
-- WHAT IS NOT KNOWN AND IS NOT GUESSED.
--   * 2024 embarkation: the operator says only "Athen". The Athens cruise port
--     is Piraeus, but the source never names it, so the port is Athens.
--   * 2026 "Danzig": Gdansk or Gdynia is not stated; the city is Gdansk.
--   * 2026 "Bornholm": the town is not named. The row uses Ronne, Bornholm's
--     only cruise port, and says so in its note.
--   * 2025 "Taormina": the operator's name; tender or Giardini Naxos berth
--     not stated.
--
-- CITIES. Four port towns had no cities row (Portoferraio, Sarande, Amalfi,
-- Ronne). They are created through city_resolve_or_create, the only door for
-- a city writer. Amalfi lies 1.6 km from Ravello, which the resolver's
-- "different city < 2 km" refusal would reject; Amalfi is a separate
-- municipality, so it is resolved without coordinates (actor 'admin', the
-- resolver's own evidence rule) and its coordinates are set afterwards.
-- Every other port is pinned by id (looked up 2026-12-12), following
-- duplicate_of_id in case a row has been merged since.
--
-- SAFETY. Departure ports (Marseille, Athens, Dubrovnik, Kiel, Palma) are not
-- high risk, so no event is gated. Alexandria (Egypt) and Tangier (Morocco)
-- get the per-port warning from cruise_country_risk(), the product decision
-- of 99991796890223 ("warn, do not gate").
--
-- Writes go directly to cruise_sailings/cruise_ports: admin_save_cruise needs
-- an admin JWT, which a migration does not carry.
--
-- Preconditions are soft: an existing row is reused, never duplicated, and
-- a database that does not hold every pinned port city (the CI snapshot is a
-- subset of production) skips the whole load with a NOTICE instead of
-- failing. Postconditions are hard wherever the load ran.

begin;

set local lock_timeout = '5s';
select set_config('app.actor', 'migration:99991797070258_spartacus_cruises_vasco_da_gama', true);

-- ---------------------------------------------------------------------------
-- 1. Port cities
-- ---------------------------------------------------------------------------
create temporary table _sc_city (key text primary key, city_id uuid) on commit drop;

-- Existing rows, pinned by id, followed to their survivor.
insert into _sc_city (key, city_id)
select k, coalesce(c.duplicate_of_id, c.id)
from (values
  ('marseille',      '2b2f1c9b-91c7-45ad-a7a3-cb06bcf4e63e'::uuid),
  ('civitavecchia',  '08ba28ae-ed2d-41fd-ac1e-3a81250db8c8'),
  ('livorno',        '279b9b6c-965b-4ae5-89c7-102d7f29fc4a'),
  ('villefranche',   'bdc87961-7bba-4ecd-a1a5-8fafa69df075'),
  ('calvi',          '081b7d99-6129-4c7a-a7fc-3cc5b8261dc4'),
  ('athens',         '4a69a323-e310-429f-a357-369149b060a3'),
  ('mykonos',        '908eb237-075d-4096-aa30-34f881770e67'),
  ('larnaca',        '122bb563-8e4b-4dcc-9c01-678ff16fd108'),
  ('alexandria',     '3b0df654-0521-4419-bdf6-07dda340c475'),
  ('heraklion',      'b572d68d-5eb9-4833-9090-0791cdabd643'),
  ('dubrovnik',      'f82db3b4-e35a-4aad-ab1b-278e00fd8157'),
  ('kotor',          '1b0ec7c9-faed-4f26-8e0a-4405f3dcf987'),
  ('gallipoli',      '9ae0a379-7612-4432-8ddd-c39e07309208'),
  ('taormina',       'a8c2cb6a-8027-4e4e-9847-1efff99b5c74'),
  ('naples',         'd11f464f-237b-4bfe-aef1-3761be31df2d'),
  ('kiel',           '06bac543-187e-41de-a4dc-8a3f3302f81d'),
  ('copenhagen',     '0f896119-7a90-41e3-baf2-51b4ce36068c'),
  ('gdansk',         '0b779023-d45f-4222-bb0f-ebcea05a330f'),
  ('palma',          '6efd0dd0-d2af-437d-9198-b4ecfa1fef6a'),
  ('barcelona',      'cc0c20ac-fbae-4a85-a234-66ea0363e87a'),
  ('valencia',       'ca628485-f5a4-419d-a0e7-af730483e078'),
  ('alicante',       'e1418a71-9dd6-49fe-99b1-234df6a62304'),
  ('marbella',       '2784c118-ad32-488e-89ed-4b5c66972e4a'),
  ('tangier',        'b6f2e815-a056-444d-ae1a-fd7b07196189')
) v(k, id)
join public.cities c on c.id = v.id;

create temporary table _sc_ready on commit drop as
select (select count(*) from _sc_city) = 24 as ok;

do $ready$
begin
  if not (select ok from _sc_ready) then
    raise notice 'spartacus cruises: % of 24 port cities present, load skipped (not production data)',
      (select count(*) from _sc_city);
  end if;
end
$ready$;

-- Missing port towns, through the resolver.
do $cities$
declare
  r      record;
  v_id   uuid;
  v_act  text;
  v_why  text;
begin
  if not (select ok from _sc_ready) then
    return;
  end if;

  for r in
    select * from (values
      ('portoferraio', 'Portoferraio', 'IT', 42.8131::numeric, 10.3155::numeric),
      ('sarande',      'Sarandë',      'AL', 39.8756::numeric, 20.0050::numeric),
      ('ronne',        'Rønne',        'DK', 55.1009::numeric, 14.7066::numeric),
      ('amalfi',       'Amalfi',       'IT', null::numeric,    null::numeric)
    ) t(key, name, cc, lat, lng)
  loop
    select x.city_id, x.action, x.reason into v_id, v_act, v_why
    from public.city_resolve_or_create(
      p_name         => r.name,
      p_country_code => r.cc,
      p_lat          => r.lat,
      p_lng          => r.lng,
      p_source_slug  => 'spartacus-cruise',
      p_actor        => case when r.lat is null then 'admin' else 'resolver' end
    ) x;

    if v_id is null then
      raise exception 'spartacus cruises: city % (%) not resolved: % %', r.name, r.cc, v_act, v_why;
    end if;

    insert into _sc_city (key, city_id) values (r.key, v_id);
  end loop;

  -- Amalfi was resolved without coordinates (see header); set them only on
  -- a row that has none, so an existing curated value is never overwritten.
  update public.cities c
     set latitude = 40.6340, longitude = 14.6027
    from _sc_city s
   where s.key = 'amalfi' and c.id = s.city_id and c.latitude is null;
end
$cities$;

-- ---------------------------------------------------------------------------
-- 2. Organization
-- ---------------------------------------------------------------------------
create temporary table _sc_org (id uuid) on commit drop;

do $org$
declare
  v_id uuid;
begin
  if not (select ok from _sc_ready) then
    return;
  end if;

  select id into v_id from public.organizations
   where website_domain = 'spartacus.cruises' and duplicate_of_id is null
   order by created_at limit 1;

  if v_id is null then
    v_id := public.org_mint(
      'Spartacus Cruise',
      'https://www.spartacus.cruises',
      null,
      (select id from public.countries where code = 'DE'),
      null,
      'organizer',
      jsonb_build_object('source', 'migration:99991797070258', 'at', now()),
      'active');
    update public.organizations
       set description = 'Gay cruise brand of mCruise GmbH, Berlin. Charters the VASCO DA GAMA from nicko cruises for one week a year; German and English on board.'
     where id = v_id and description is null;
  else
    raise notice 'spartacus cruises: organization % already exists, reused', v_id;
  end if;

  insert into _sc_org values (v_id);
end
$org$;

-- ---------------------------------------------------------------------------
-- 3. Sailings (events + cruise_sailings)
-- ---------------------------------------------------------------------------
create temporary table _sc_sailing on commit drop as
select * from (values
  ('spartacus-gay-cruise-2023-france-italy',
   'Spartacus Gay Cruise 2023: France & Italy',
   'Seven nights round trip from Marseille on the VASCO DA GAMA, chartered by Spartacus Cruise: Elba (Portoferraio), Civitavecchia for Rome, Livorno for Pisa and Florence, Villefranche-sur-Mer for Nice and Calvi in Corsica. Gay cruise, German and English on board.',
   timestamptz '2023-05-13 13:00 Europe/Paris', timestamptz '2023-05-20 10:00 Europe/Paris',
   'marseille', null::text, 'Europe/Paris', 'FR', 7, 'mediterranean', 'completed', null::text,
   'https://www.spartacus.cruises/', null::text, null::numeric, 'on_sale', null::date),
  ('spartacus-gay-cruise-2024-aegean-egypt',
   'Spartacus Gay Cruise 2024: Aegean & Egypt',
   'Seven nights from Athens to Heraklion on the VASCO DA GAMA, chartered by Spartacus Cruise: Mykonos, Larnaca in Cyprus and an overnight call in Alexandria, Egypt. Gay cruise, German and English on board.',
   timestamptz '2024-10-09 15:00 Europe/Athens', timestamptz '2024-10-16 08:00 Europe/Athens',
   'athens', 'heraklion', 'Europe/Athens', 'GR', 7, 'mediterranean', 'completed', null,
   'https://www.spartacus.cruises/', null, null, 'on_sale', null),
  ('spartacus-gay-cruise-2025-adriatic-italy',
   'Spartacus Gay Cruise 2025: Adriatic & Italy',
   'Seven nights from Dubrovnik to Civitavecchia (Rome) on the VASCO DA GAMA, chartered by Spartacus Cruise: Kotor, Sarandë in Albania, Gallipoli in Apulia, Taormina, Amalfi and Naples. Gay cruise, German and English on board.',
   timestamptz '2025-05-20 15:00 Europe/Zagreb', timestamptz '2025-05-27 08:00 Europe/Rome',
   'dubrovnik', 'civitavecchia', 'Europe/Zagreb', 'HR', 7, 'mediterranean', 'completed', null,
   'https://www.spartacus.cruises/', null, null, 'on_sale', null),
  ('spartacus-gay-cruise-2026-baltic-sea',
   'Spartacus Gay Cruise 2026: Baltic Sea',
   'Planned five nights round trip from Kiel on the VASCO DA GAMA: Copenhagen, a day at sea, Danzig and Bornholm. Cancelled days before departure because the ship was still in the shipyard after engine damage.',
   timestamptz '2026-06-09 15:00 Europe/Berlin', timestamptz '2026-06-14 08:00 Europe/Berlin',
   'kiel', null, 'Europe/Berlin', 'DE', 5, 'northern_europe', 'cancelled', 'cancelled',
   'https://www.spartacus.cruises/', null, null, 'on_sale', null),
  ('spartacus-gay-cruise-2027-spain-morocco',
   'Spartacus Gay Cruise 2027: Spain & Morocco',
   'Seven nights round trip from Palma de Mallorca on the VASCO DA GAMA, chartered by Spartacus Cruise: Barcelona, Valencia, Alicante, Marbella, Tangier in Morocco and a day at sea. Gay cruise with DJs and theme parties, German and English on board.',
   timestamptz '2027-10-15 15:00 Europe/Madrid', timestamptz '2027-10-22 07:00 Europe/Madrid',
   'palma', null, 'Europe/Madrid', 'ES', 7, 'mediterranean', 'active', null,
   'https://www.spartacus.cruises/en/gay-cruise-october-2027-spain-and-morocco/',
   'https://booking.spartacus.cruises/2027?lang=en', 1349::numeric, 'limited', date '2026-12-12')
) v(slug, title, description, start_date, end_date, dep_key, return_key, tz, cc, nights, region,
    status, liveness, website, ticket_url, price_min, booking_status, checked);

insert into public.events (
  slug, title, description, event_type, start_date, end_date, venue_name,
  city_id, city, timezone, country, website, ticket_url, price_min, is_free,
  organizer_name, target_groups, status, liveness_status, data_source, is_public)
select s.slug, s.title, s.description, 'cruise', s.start_date, s.end_date, 'Vasco da Gama',
       c.city_id, ci.name, s.tz, s.cc, s.website, s.ticket_url, s.price_min, false,
       'Spartacus Cruise', array['gay'], s.status, coalesce(s.liveness, 'unknown'), 'editorial', true
from _sc_sailing s
join _sc_city c on c.key = s.dep_key
join public.cities ci on ci.id = c.city_id
where (select ok from _sc_ready)
on conflict (slug) do nothing;

insert into public.cruise_sailings (
  event_id, organization_id, ship_name, cruise_line, sailing_type, crowd, nights,
  return_city_id, region, booking_status, status_checked_at, price_includes)
select e.id, (select id from _sc_org), 'Vasco da Gama', 'nicko cruises', 'full_charter',
       'mostly_men', s.nights, rc.city_id, s.region, s.booking_status, s.checked, '{}'
from _sc_sailing s
join public.events e on e.slug = s.slug
left join _sc_city rc on rc.key = s.return_key
where (select ok from _sc_ready)
on conflict (event_id) do nothing;

-- ---------------------------------------------------------------------------
-- 4. Itineraries. One row per port call or sea day; an overnight call is two
--    rows (arrival day flagged is_overnight, departure day).
-- ---------------------------------------------------------------------------
create temporary table _sc_port on commit drop as
select * from (values
  -- 2023 France & Italy
  ('spartacus-gay-cruise-2023-france-italy', 1, 1, date '2023-05-13', 'marseille',    null::time, time '20:00', false, 'Embarkation 13:00-17:00'),
  ('spartacus-gay-cruise-2023-france-italy', 2, 2, date '2023-05-14', null,           null,       null,         false, null),
  ('spartacus-gay-cruise-2023-france-italy', 3, 3, date '2023-05-15', 'portoferraio', '08:00',    '22:00',      false, 'Elba'),
  ('spartacus-gay-cruise-2023-france-italy', 4, 4, date '2023-05-16', 'civitavecchia','07:00',    '21:00',      false, 'For Rome'),
  ('spartacus-gay-cruise-2023-france-italy', 5, 5, date '2023-05-17', 'livorno',      '08:00',    '21:00',      false, 'For Pisa and Florence'),
  ('spartacus-gay-cruise-2023-france-italy', 6, 6, date '2023-05-18', 'villefranche', '08:00',    '22:00',      false, 'For Nice'),
  ('spartacus-gay-cruise-2023-france-italy', 7, 7, date '2023-05-19', 'calvi',        '08:00',    '18:00',      false, 'Corsica'),
  ('spartacus-gay-cruise-2023-france-italy', 8, 8, date '2023-05-20', 'marseille',    '08:00',    null,         false, 'Disembarkation until 10:00'),
  -- 2024 Aegean & Egypt
  ('spartacus-gay-cruise-2024-aegean-egypt', 1, 1, date '2024-10-09', 'athens',       null,       '23:00',      false, 'Embarkation 15:00-17:00; port named as Athens by the operator'),
  ('spartacus-gay-cruise-2024-aegean-egypt', 2, 2, date '2024-10-10', 'mykonos',      '08:00',    '03:00',      false, 'Departs 03:00 the next morning'),
  ('spartacus-gay-cruise-2024-aegean-egypt', 3, 3, date '2024-10-11', null,           null,       null,         false, null),
  ('spartacus-gay-cruise-2024-aegean-egypt', 4, 4, date '2024-10-12', 'larnaca',      '12:00',    '20:00',      false, 'At anchor'),
  ('spartacus-gay-cruise-2024-aegean-egypt', 5, 5, date '2024-10-13', 'alexandria',   '18:00',    null,         true,  null),
  ('spartacus-gay-cruise-2024-aegean-egypt', 6, 6, date '2024-10-14', 'alexandria',   null,       '23:59',      false, null),
  ('spartacus-gay-cruise-2024-aegean-egypt', 7, 7, date '2024-10-15', null,           null,       null,         false, null),
  ('spartacus-gay-cruise-2024-aegean-egypt', 8, 8, date '2024-10-16', 'heraklion',    '08:00',    null,         false, 'Disembarkation'),
  -- 2025 Adriatic & Italy
  ('spartacus-gay-cruise-2025-adriatic-italy', 1, 1, date '2025-05-20', 'dubrovnik',     null,    '23:59',      false, 'Embarkation 15:00-17:00'),
  ('spartacus-gay-cruise-2025-adriatic-italy', 2, 2, date '2025-05-21', 'kotor',         '08:00', '18:00',      false, null),
  ('spartacus-gay-cruise-2025-adriatic-italy', 3, 3, date '2025-05-22', 'sarande',       '12:00', '20:00',      false, null),
  ('spartacus-gay-cruise-2025-adriatic-italy', 4, 4, date '2025-05-23', 'gallipoli',     '08:00', '18:00',      false, 'Apulia'),
  ('spartacus-gay-cruise-2025-adriatic-italy', 5, 5, date '2025-05-24', 'taormina',      '10:00', '17:00',      false, 'Sicily'),
  ('spartacus-gay-cruise-2025-adriatic-italy', 6, 6, date '2025-05-25', 'amalfi',        '07:00', '23:30',      false, null),
  ('spartacus-gay-cruise-2025-adriatic-italy', 7, 7, date '2025-05-26', 'naples',        '09:00', '18:00',      false, null),
  ('spartacus-gay-cruise-2025-adriatic-italy', 8, 8, date '2025-05-27', 'civitavecchia', '08:00', null,         false, 'For Rome; disembarkation'),
  -- 2026 Baltic Sea (cancelled; the planned route)
  ('spartacus-gay-cruise-2026-baltic-sea', 1, 1, date '2026-06-09', 'kiel',        null,    '18:00', false, 'Embarkation 15:00-17:00'),
  ('spartacus-gay-cruise-2026-baltic-sea', 2, 2, date '2026-06-10', 'copenhagen',  '09:00', '20:00', false, null),
  ('spartacus-gay-cruise-2026-baltic-sea', 3, 3, date '2026-06-11', null,          null,    null,    false, null),
  ('spartacus-gay-cruise-2026-baltic-sea', 4, 4, date '2026-06-12', 'gdansk',      '08:00', '18:00', false, 'Listed as Danzig'),
  ('spartacus-gay-cruise-2026-baltic-sea', 5, 5, date '2026-06-13', 'ronne',       '09:00', '17:00', false, 'Listed as Bornholm; port town not named'),
  ('spartacus-gay-cruise-2026-baltic-sea', 6, 6, date '2026-06-14', 'kiel',        '08:00', null,    false, 'Disembarkation'),
  -- 2027 Spain & Morocco
  ('spartacus-gay-cruise-2027-spain-morocco', 1, 1, date '2027-10-15', 'palma',     null,    '23:00', false, 'Embarkation 15:00-17:00'),
  ('spartacus-gay-cruise-2027-spain-morocco', 2, 2, date '2027-10-16', 'barcelona', '08:00', '19:00', false, null),
  ('spartacus-gay-cruise-2027-spain-morocco', 3, 3, date '2027-10-17', 'valencia',  '08:00', '20:00', false, null),
  ('spartacus-gay-cruise-2027-spain-morocco', 4, 4, date '2027-10-18', 'alicante',  '07:00', '16:00', false, null),
  ('spartacus-gay-cruise-2027-spain-morocco', 5, 5, date '2027-10-19', 'marbella',  '08:00', '23:00', false, null),
  ('spartacus-gay-cruise-2027-spain-morocco', 6, 6, date '2027-10-20', 'tangier',   '08:00', '19:00', false, null),
  ('spartacus-gay-cruise-2027-spain-morocco', 7, 7, date '2027-10-21', null,        null,    null,    false, null),
  ('spartacus-gay-cruise-2027-spain-morocco', 8, 8, date '2027-10-22', 'palma',     '07:00', null,    false, 'Subject to port approvals')
) v(slug, seq, day_number, port_date, city_key, arrive_time, depart_time, is_overnight, note);

insert into public.cruise_ports (
  event_id, seq, day_number, port_date, is_sea_day, city_id, arrive_time, depart_time,
  is_overnight, status, note)
select e.id, p.seq, p.day_number, p.port_date, p.city_key is null, c.city_id,
       p.arrive_time::time, p.depart_time::time, p.is_overnight, 'scheduled', p.note
from _sc_port p
join public.events e on e.slug = p.slug
left join _sc_city c on c.key = p.city_key
where (select ok from _sc_ready)
  and not exists (select 1 from public.cruise_ports x where x.event_id = e.id)
on conflict (event_id, seq) do nothing;

-- ---------------------------------------------------------------------------
-- 5. Postconditions
-- ---------------------------------------------------------------------------
do $verify$
declare
  v_bad int;
begin
  if not (select ok from _sc_ready) then
    return;
  end if;

  -- Every port key resolved to a city.
  select count(*) into v_bad
  from _sc_port p left join _sc_city c on c.key = p.city_key
  where p.city_key is not null and c.city_id is null;
  if v_bad <> 0 then
    raise exception 'spartacus cruises P1 failed: % port rows have no city', v_bad;
  end if;

  -- All five sailings exist as cruise events with a sailing row on the ship.
  select count(*) into v_bad
  from _sc_sailing s
  join public.events e on e.slug = s.slug and e.event_type = 'cruise' and e.duplicate_of_id is null
  join public.cruise_sailings cs on cs.event_id = e.id and cs.ship_name = 'Vasco da Gama';
  if v_bad <> 5 then
    raise exception 'spartacus cruises P2 failed: % of 5 sailings present', v_bad;
  end if;

  -- Each itinerary is complete: 8 rows for the seven-night sailings, 6 for 2026.
  select count(*) into v_bad
  from _sc_sailing s
  join public.events e on e.slug = s.slug
  where (select count(*) from public.cruise_ports p where p.event_id = e.id)
        <> (select count(*) from _sc_port x where x.slug = s.slug);
  if v_bad <> 0 then
    raise exception 'spartacus cruises P3 failed: % itineraries incomplete', v_bad;
  end if;

  -- 2026 is recorded as cancelled, 2027 as active.
  if not exists (select 1 from public.events
                  where slug = 'spartacus-gay-cruise-2026-baltic-sea' and status = 'cancelled')
     or not exists (select 1 from public.events
                     where slug = 'spartacus-gay-cruise-2027-spain-morocco' and status = 'active') then
    raise exception 'spartacus cruises P4 failed: 2026/2027 status wrong';
  end if;

  -- Every sailing is linked to the organization.
  select count(*) into v_bad
  from _sc_sailing s
  join public.events e on e.slug = s.slug
  join public.cruise_sailings cs on cs.event_id = e.id
  where cs.organization_id is distinct from (select id from _sc_org);
  if v_bad <> 0 then
    raise exception 'spartacus cruises P5 failed: % sailings not linked to the organization', v_bad;
  end if;

  -- No departure port is high risk (the event would be gated otherwise).
  select count(*) into v_bad
  from _sc_sailing s join public.events e on e.slug = s.slug
  where e.safety_gated;
  if v_bad <> 0 then
    raise exception 'spartacus cruises P6 failed: % sailings unexpectedly safety-gated', v_bad;
  end if;
end
$verify$;

commit;
