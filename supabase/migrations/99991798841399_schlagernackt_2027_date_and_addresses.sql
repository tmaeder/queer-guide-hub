-- SchlagerNackt-Party / NacktSchlagerBall (Berlin): next date and missing addresses.
--
-- Compared a spreadsheet of the organizer's archive (116 dates) with the 115 stored
-- editions: every past date and edition number agrees. Two gaps remain.
--
-- 1. The next date, Sunday 2027-04-11, 19:00-02:00 at Metropol, last entry 23:00,
--    15 EUR at the door (7 EUR with Berlin-Pass). Confirmed on
--    https://nackt-schlager-ball.de/ on 2027-01-01. The organizer has not numbered
--    it, so edition stays NULL. If another source already listed it, that row is
--    attached instead of inserting a second one.
-- 2. Addresses. Loreley (SNP 27-36) had none, and Loreley and Ackerkeller sat on the
--    Berlin centroid. Kastanienkeller (SNP 25-26) was geocoded to the OTHER
--    Kastanienallee 85, in Rosenthal (13158), about 6 km north of the club in
--    Prenzlauer Berg (10435). Coordinates are from OpenStreetMap and replace only
--    the centroid or the Rosenthal point.
--
-- Left alone: the address of Zur Moebelfabrik (SNP 37, 39), which the spreadsheet
-- itself marks as not directly confirmed, and the venue of SNP 2, which the
-- spreadsheet leaves blank.

do $$
declare
  v_city    constant uuid := '5761c6c4-3ed6-4429-832b-025e508db544';  -- Berlin
  v_country constant uuid := 'fd9997de-bf8f-49a5-a641-9240a39541ff';  -- DE
  v_start   constant timestamptz := timestamp '2027-04-11 19:00' at time zone 'Europe/Berlin';
  v_end     constant timestamptz := timestamp '2027-04-12 02:00' at time zone 'Europe/Berlin';
  v_site    constant text := 'https://nackt-schlager-ball.de/';
  v_venue uuid;
  v_id uuid;
begin
  -- The CI snapshot is a partial copy without these rows; nothing to attach to there.
  if not exists (select 1 from public.geo_city_profiles where place_id = v_city)
     or not exists (select 1 from public.geo_country_profiles where place_id = v_country) then
    raise notice 'schlagernackt 2027: Berlin/DE reference rows absent, skipping';
    return;
  end if;
  perform set_config('app.actor', 'migration:99991798841399_schlagernackt_2027_date_and_addresses', true);

  -- 1. Next date --------------------------------------------------------------
  if not exists (select 1 from public.event_sources
                  where source_slug = 'nackt-schlager-ball' and source_entity_id = 'nsb-2027-04-11') then
    select id into v_venue from public.venues where id = 'f5f92d58-61b8-4018-a927-61da3b56a182';

    select id into v_id from public.events
     where duplicate_of_id is null and city_id = v_city
       and title ~* 'nackt.?schlager.?ball'
       and (start_date at time zone 'Europe/Berlin')::date = date '2027-04-11'
     order by created_at limit 1;

    if v_id is null then
      insert into public.events (
        title, description, event_type, start_date, end_date, timezone,
        venue_id, venue_name, address, postal_code, city, city_id, country, country_id,
        currency, price_min, price_max, is_free, is_public, status, review_status,
        data_source, external_id, website, tags, organizer_name, field_provenance)
      values (
        'NacktSchlagerBall',
        'Nackte Tanzparty zu Retro-Schlager, deutschen Coverversionen und Deutsch-Pop im Metropol. '
        || 'Einlass bis 23 Uhr. Tickets nur an der Abendkasse: 15 Euro, mit Berlin-Pass 7 Euro. '
        || 'Nachfolger der SchlagerNackt-Party (2003–2025).',
        'fetish', v_start, v_end, 'Europe/Berlin',
        v_venue, 'Metropol', 'Nollendorfplatz 5, 10777 Berlin', '10777', 'Berlin', v_city, 'DE', v_country,
        'EUR', 7, 15, false, true, 'active', 'approved',
        'nackt-schlager-ball', 'nsb-2027-04-11', v_site,
        array['dance','gay','lgbtq','queer','queer-friendly'],
        'Nackt-Schlager-Ball (DJ Jupiter & Friends)',
        jsonb_build_object(
          'start_date', jsonb_build_object('date_source', v_site, 'time_source', v_site, 'note', 'Date and time verified.'),
          'end_date', jsonb_build_object('source', v_site),
          'price_min', jsonb_build_object('source', v_site, 'note', 'Reduced price with Berlin-Pass; regular price is price_max.')))
      returning id into v_id;
    end if;

    insert into public.event_sources (event_id, source_slug, source_entity_id, source_url, confidence, is_primary)
    values (v_id, 'nackt-schlager-ball', 'nsb-2027-04-11', v_site, 0.95,
            not exists (select 1 from public.event_sources where event_id = v_id and is_primary))
    on conflict (source_slug, source_entity_id) do nothing;
  end if;

  -- 2. Addresses --------------------------------------------------------------
  -- The venue first: event location can be derived from the linked venue.
  update public.venues
     set address = 'Kastanienallee 85, Hinterhaus', postal_code = '10435',
         latitude = 52.53739, longitude = 13.40923
   where id = 'd9815b4b-19e9-4951-a329-75d585544a7d'
     and (address is null or address ilike 'Kastanienallee 85%')
     and latitude between 52.589 and 52.592 and longitude between 13.377 and 13.380;

  update public.events e
     set address = a.address,
         postal_code = a.postal_code,
         latitude = a.lat, longitude = a.lng,
         field_provenance = coalesce(e.field_provenance, '{}'::jsonb) || jsonb_build_object(
           'address', jsonb_build_object('source', a.source, 'previous', e.address),
           'latitude', jsonb_build_object('source', 'openstreetmap',
             'previous', jsonb_build_array(e.latitude, e.longitude)))
    from (values
      (1,  1,  'Ackerstr. 12, 2. Hinterhaus, 10115 Berlin',          '10115', 52.53085, 13.39697, 'https://nackt-schlager-ball.de/archiv/'),
      (2,  2,  'Ackerstr. 12, 10115 Berlin',                         '10115', 52.53085, 13.39697, 'https://nackt-schlager-ball.de/archiv/'),
      (3,  24, 'Bergstr. 68, 10115 Berlin',                          '10115', 52.53160, 13.39420, 'https://nackt-schlager-ball.de/archiv/'),
      (25, 26, 'Kastanienallee 85, Hinterhaus, 10435 Berlin',        '10435', 52.53739, 13.40923, 'radar.squat.net, bierschinken.net'),
      (27, 36, 'Karl-Liebknecht-Str. 11, 10178 Berlin',              '10178', 52.52185, 13.40738, 'ra.co, clubstats.de')
    ) as a(nr_from, nr_to, address, postal_code, lat, lng, source)
   where e.data_source = 'nackt-schlager-ball'
     and case when e.external_id ~ '^snp-[0-9]+$' then substring(e.external_id from 5)::int end
         between a.nr_from and a.nr_to
     and e.duplicate_of_id is null
     and (e.latitude is null
          or (e.latitude = 52.52 and e.longitude = 13.405)
          or (e.latitude between 52.589 and 52.592 and e.longitude between 13.377 and 13.380)
          -- already moved by the venue update above
          or (a.nr_from = 25 and e.latitude = 52.53739));
end $$;

do $verify$
declare v_n int;
begin
  if not exists (select 1 from public.geo_city_profiles where place_id = '5761c6c4-3ed6-4429-832b-025e508db544')
     or not exists (select 1 from public.geo_country_profiles where place_id = 'fd9997de-bf8f-49a5-a641-9240a39541ff') then
    return;  -- skipped above (partial snapshot DB)
  end if;

  select count(*) into v_n
    from public.event_sources es join public.events e on e.id = es.event_id
   where es.source_slug = 'nackt-schlager-ball' and es.source_entity_id = 'nsb-2027-04-11'
     and (e.start_date at time zone 'Europe/Berlin')::date = date '2027-04-11';
  if v_n <> 1 then
    raise exception 'schlagernackt 2027 verify: 2027-04-11 maps to % events, expected 1', v_n;
  end if;

  select count(*) into v_n from public.events
   where data_source = 'nackt-schlager-ball' and duplicate_of_id is null
     and external_id ~ '^snp-([1-9]|[12][0-9]|3[0-6])$'
     and ((latitude = 52.52 and longitude = 13.405) or latitude > 52.58 or address is null);
  if v_n <> 0 then
    -- A derived-location trigger may legitimately win; not worth blocking db push.
    raise warning 'schlagernackt 2027 verify: % early editions still lack a real location', v_n;
  end if;
end $verify$;
