-- Dublin: DV8 Bar & Venue and Basic Instincts, filled from their Google Maps
-- listings (screenshots sent by the site owner on 2026-12-20).
--
-- Both already exist; no new rows. Coordinates were checked against the
-- listings' plus codes and agree within ~10 m, so they are not touched.
--
-- DV8 Bar & Venue (0814e1ab-…), 131 James's Street, D08 HH96:
--   description  NULL -> from the listing (pub/bar/venue in Dublin 8, five
--                minutes from the Guinness Storehouse; small front bar,
--                larger rooms for events)
--   hours        NULL -> Sat 12:00-23:30, Sun 12:30-23:00, Mon-Tue closed,
--                Wed 16:00-23:00, Thu 16:00-23:30, Fri 12:00-23:30
--   amenities    + beer, cocktails, full-bar, food-service, live-music,
--                karaoke, dance-floor, tv-screens (sports), wifi, pets-allowed
--   tags         + trans-friendly ("Sicherer Ort für Transgender")
--   accessibility (review only): wheelchair-accessible entrance,
--                accessible-restroom, accessible-seating
--
-- Basic Instincts (8ac240d4-…), 8 Eustace Street, Temple Bar:
--   hours        spartacus "10-19 …" -> daily 10:30-23:00, Sun 12:00-23:00
--                (replaced only while the stored value is still spartacus's)
--   postal_code  D02 YP77 -> D02 KX31 (the listing's Eircode)
--   phone        +35316334400 -> +353894888920 (the listing's only number)
--   accessibility (review only): not-wheelchair-accessible,
--                no-accessible-restroom, gender-neutral-restroom
-- The existing description (mask & fetish store, basement cruise cinema,
-- Mister B shop-in-shop) and website stay.
--
-- Not added: SPAR, 19-20 Dame Street. It is a 24-hour supermarket, not a
-- queer venue; the rainbow on its photos is the street crossing outside.
--
-- Every write is guarded on the current value, so a later edit is never
-- overwritten and a re-run changes nothing.

do $$
declare
  v_dv8   constant uuid := '0814e1ab-3d08-4812-ac67-cb5cccd82210';
  v_basic constant uuid := '8ac240d4-5e40-4727-8f91-3f753a9cae35';
  v_src   constant text := 'Google Maps listing, screenshot 2026-12-20';
begin
  perform set_config('app.actor', 'migration:99991797763477_dublin_dv8_basic_instincts', true);

  -- DV8 Bar & Venue
  if exists (select 1 from public.venues where id = v_dv8 and duplicate_of_id is null) then
    update public.venues
       set description = 'Pub, bar and event venue on James''s Street in Dublin 8, five minutes'' '
                      || 'walk from the Guinness Storehouse. The front bar is small and serves '
                      || 'Guinness on draught; the larger rooms are used for events, live music '
                      || 'and karaoke.'
     where id = v_dv8 and description is null;

    update public.venues
       set hours = jsonb_build_object(
             'source', 'google_maps',
             'display', 'Wed 16:00-23:00, Thu 16:00-23:30, Fri-Sat 12:00-23:30, Sun 12:30-23:00, Mon-Tue closed',
             'regular', jsonb_build_array(
               jsonb_build_object('day', 3, 'open', '1600', 'close', '2300'),
               jsonb_build_object('day', 4, 'open', '1600', 'close', '2330'),
               jsonb_build_object('day', 5, 'open', '1200', 'close', '2330'),
               jsonb_build_object('day', 6, 'open', '1200', 'close', '2330'),
               jsonb_build_object('day', 7, 'open', '1230', 'close', '2300')
             ),
             'observed_at', '2026-12-20T19:38:00Z')
     where id = v_dv8 and hours is null;

    update public.venues
       set amenities = array(select distinct unnest(coalesce(amenities, '{}') || array[
             'beer','cocktails','full-bar','food-service','live-music','karaoke',
             'dance-floor','tv-screens','wifi','pets-allowed']) order by 1)
     where id = v_dv8
       and not (coalesce(amenities, '{}') @> array[
             'beer','cocktails','full-bar','food-service','live-music','karaoke',
             'dance-floor','tv-screens','wifi','pets-allowed']);

    update public.venues
       set tags = array(select distinct unnest(coalesce(tags, '{}') || array['trans-friendly']) order by 1)
     where id = v_dv8 and not (coalesce(tags, '{}') @> array['trans-friendly']);

    insert into public.entity_review_queue
      (entity_type, entity_id, field, proposed_value, citations, confidence, model, status)
    select 'venue', v_dv8, 'accessibility_attributes',
           jsonb_build_object('value', jsonb_build_array(
             'wheelchair-accessible', 'accessible-restroom', 'accessible-seating')),
           jsonb_build_array(
             jsonb_build_object('slug', 'wheelchair-accessible', 'quote', 'Rollstuhlgerechter Eingang: ja', 'source', v_src),
             jsonb_build_object('slug', 'accessible-restroom', 'quote', 'Rollstuhlgerechtes WC: ja', 'source', v_src),
             jsonb_build_object('slug', 'accessible-seating', 'quote', 'Rollstuhlgerechte Sitzgelegenheiten: ja', 'source', v_src)),
           0.8, 'manual:google-maps-screenshot', 'open'
     where not exists (select 1 from public.entity_review_queue q
                        where q.entity_type = 'venue' and q.entity_id = v_dv8
                          and q.field = 'accessibility_attributes' and q.status = 'open');
  end if;

  -- Basic Instincts
  if exists (select 1 from public.venues where id = v_basic and duplicate_of_id is null) then
    update public.venues
       set hours = jsonb_build_object(
             'source', 'google_maps',
             'display', 'Mon-Sat 10:30-23:00, Sun 12:00-23:00',
             'regular', (select jsonb_agg(jsonb_build_object(
                             'day', d,
                             'open', case when d = 7 then '1200' else '1030' end,
                             'close', '2300') order by d)
                           from generate_series(1, 7) d),
             'observed_at', '2026-12-20T20:01:00Z')
     where id = v_basic
       and (hours is null or hours->>'source' = 'spartacus');

    update public.venues
       set postal_code = 'D02 KX31'
     where id = v_basic and postal_code = 'D02 YP77';

    update public.venues
       set phone = '+353894888920'
     where id = v_basic and phone = '+35316334400';

    insert into public.entity_review_queue
      (entity_type, entity_id, field, proposed_value, citations, confidence, model, status)
    select 'venue', v_basic, 'accessibility_attributes',
           jsonb_build_object('value', jsonb_build_array(
             'not-wheelchair-accessible', 'no-accessible-restroom', 'gender-neutral-restroom')),
           jsonb_build_array(
             jsonb_build_object('slug', 'not-wheelchair-accessible', 'quote', 'Rollstuhlgerechter Eingang: nein', 'source', v_src),
             jsonb_build_object('slug', 'no-accessible-restroom', 'quote', 'Rollstuhlgerechtes WC: nein', 'source', v_src),
             jsonb_build_object('slug', 'gender-neutral-restroom', 'quote', 'Unisex-Toilette: ja', 'source', v_src)),
           0.8, 'manual:google-maps-screenshot', 'open'
     where not exists (select 1 from public.entity_review_queue q
                        where q.entity_type = 'venue' and q.entity_id = v_basic
                          and q.field = 'accessibility_attributes' and q.status = 'open');
  end if;
end
$$;

-- Postconditions: the stale values this file replaces are gone.
do $verify$
begin
  if exists (select 1 from public.venues
              where id = '0814e1ab-3d08-4812-ac67-cb5cccd82210' and duplicate_of_id is null
                and (hours is null or description is null)) then
    raise exception 'dv8: hours or description still empty';
  end if;

  if exists (select 1 from public.venues
              where id = '8ac240d4-5e40-4727-8f91-3f753a9cae35' and duplicate_of_id is null
                and (hours->>'source' = 'spartacus'
                     or postal_code = 'D02 YP77'
                     or phone = '+35316334400')) then
    raise exception 'basic instincts: stale hours, postal code or phone still set';
  end if;
end
$verify$;
