-- Belfast and Krefeld: Belfast Trans Resource Centre and together krefeld added,
-- The Rainbow Project completed.
--
-- Source: Google Maps screenshots sent 2026-12-26, checked the same day against
-- search results for the organisations' own pages (the sites are not reachable
-- from the build environment). Neither new place has a live row readable by the
-- public role; the inserts check again against every row.
--
-- The Rainbow Project (venue 0e6725c3): phone, email, website, hours and
--   description were empty. Contact page: 23-31 Waring Street, BT1 2DX,
--   028 9031 9030, info@rainbow-project.org, 10:00-17:00 Monday to Friday. The
--   stored postcode BT1 2DZ is corrected. Its organization (af57d949) carried
--   028 7128 3030, which the contact page gives for the Foyle office, next to
--   the Belfast address; it gets the Belfast number.
--
-- Belfast Trans Resource Centre (new): address, phone and website agree between
--   Google and belfasttrans.org.uk. Email from its contact page. Saturday hours
--   differ (Google 12-18, the centre's calendar 14-18); the calendar's are
--   stored, they lie inside Google's. Coordinates decoded from the plus code
--   H3PC+HJ. Linked to TransgenderNI, which runs it.
--
-- together krefeld (new): address, phone and website agree between Google and
--   queere-jugend-nrw.de; email and age range from there. NO HOURS: Google says
--   Sun 17-23 and Tue-Thu 16-22 with Friday closed, together-virtuell.de says
--   Tue-Thu 17-22 and Fri 17-23. No coordinates: the screenshots show no plus
--   code, the forward geocoder fills them from the address.
--
-- Accessibility claims go to the review queue, never straight onto the row.
-- Updates are guarded on the current value, so a re-run changes nothing.

do $mig$
declare
  v_belfast    uuid;
  v_belfast_co uuid;
  v_krefeld    uuid;
  v_krefeld_co uuid;
  v_btrc       uuid;
  v_tog        uuid;
  v_rainbow    constant uuid := '0e6725c3-624d-4de2-bff3-ce3c7b91dda8';
  v_rainbow_o  constant uuid := 'af57d949-1460-4a8e-8043-45ce72f597c5';
  v_tni        constant uuid := '80becc0b-df49-4e7c-8981-be6bc2fcb6b0';
  v_gmaps      constant text := 'Google Maps listing, screenshot 2026-12-26';
  v_access     constant text := 'https://belfasttrans.org.uk/about/access';
begin
  perform set_config('app.actor', 'migration:99991798290195_belfast_krefeld_community_centres', true);

  select id, country_id into v_belfast, v_belfast_co
    from public.cities where slug = 'belfast-gb-kk9r7' and duplicate_of_id is null;
  select id, country_id into v_krefeld, v_krefeld_co
    from public.cities where slug = 'krefeld' and duplicate_of_id is null;

  -- 1. The Rainbow Project
  update public.venues
     set phone       = coalesce(nullif(btrim(phone), ''), '+442890319030'),
         email       = coalesce(nullif(btrim(email), ''), 'info@rainbow-project.org'),
         website     = coalesce(nullif(btrim(website), ''), 'https://www.rainbow-project.org/'),
         postal_code = case when postal_code is null or postal_code = 'BT1 2DZ' then 'BT1 2DX' else postal_code end,
         description = coalesce(nullif(btrim(description), ''),
                         'Belfast office of The Rainbow Project, which provides support, advice and '
                      || 'community services for LGBTQIA+ people and their families in Northern Ireland.'),
         hours       = coalesce(hours, jsonb_build_object(
                         'source', 'website',
                         'display', 'Mon-Fri 10:00-17:00, Sat-Sun closed',
                         'regular', (select jsonb_agg(jsonb_build_object('day', d, 'open', '1000', 'close', '1700') order by d)
                                       from generate_series(1, 5) d),
                         'observed_at', '2026-12-26T12:00:00Z')),
         organization_id = coalesce(organization_id,
                         (select o.id from public.organizations o where o.id = v_rainbow_o and o.duplicate_of_id is null))
   where id = v_rainbow and duplicate_of_id is null
     and (phone is null or email is null or website is null or description is null
          or hours is null or organization_id is null or postal_code = 'BT1 2DZ');

  update public.organizations set phone = '+442890319030'
   where id = v_rainbow_o and duplicate_of_id is null and phone = '+442871283030';

  insert into public.entity_review_queue
    (entity_type, entity_id, field, proposed_value, citations, confidence, model, status)
  select 'venue', v_rainbow, 'accessibility_attributes',
         jsonb_build_object('value', jsonb_build_array('step-free-entrance')),
         jsonb_build_array(jsonb_build_object('slug', 'step-free-entrance', 'quote', 'Rollstuhlgerechter Eingang: ja', 'source', v_gmaps)),
         0.8, 'manual:google-maps-screenshot', 'open'
   where exists (select 1 from public.venues where id = v_rainbow and duplicate_of_id is null)
     and not exists (select 1 from public.entity_review_queue q
                      where q.entity_type = 'venue' and q.entity_id = v_rainbow
                        and q.field = 'accessibility_attributes');

  -- 2. Belfast Trans Resource Centre
  if v_belfast is null then
    raise notice 'belfast: city row absent, Trans Resource Centre skipped';
  elsif not exists (select 1 from public.venues
                     where duplicate_of_id is null
                       and (slug = 'belfast-trans-resource-centre'
                            or website ~* '^(https?://)?(www\.)?belfasttrans\.org\.uk'
                            or (city_id = v_belfast and name ilike '%trans resource cent%'))) then
    insert into public.venues (name, slug, category, address, postal_code, city, city_id, country, country_id,
                               latitude, longitude, phone, website, email, description, tags,
                               hours, organization_id, data_source)
    values ('Belfast Trans Resource Centre', 'belfast-trans-resource-centre', 'community_center',
            '98 University St', 'BT7 1HE', 'Belfast', v_belfast, 'GB', v_belfast_co,
            54.586437, -5.928438, '+443003023202', 'https://belfasttrans.org.uk/', 'hello@belfasttransrc.org',
            'Community centre for trans, non-binary, intersex and questioning people, run by TransgenderNI. '
         || 'Weekly open days, group meetings and a library of books by trans authors. '
         || 'Outside event hours, get in touch before visiting.',
            array['community-center', 'trans-community', 'queer-friendly'],
            jsonb_build_object(
              'source', 'website',
              'display', 'Wed 12:00-18:00, Sat 14:00-18:00',
              'regular', jsonb_build_array(
                jsonb_build_object('day', 3, 'open', '1200', 'close', '1800'),
                jsonb_build_object('day', 6, 'open', '1400', 'close', '1800')),
              'observed_at', '2026-12-26T12:00:00Z'),
            (select o.id from public.organizations o where o.id = v_tni and o.duplicate_of_id is null),
            'manual')
    returning id into v_btrc;

    insert into public.entity_review_queue
      (entity_type, entity_id, field, proposed_value, citations, confidence, model, status)
    values ('venue', v_btrc, 'accessibility_attributes',
            jsonb_build_object('value', jsonb_build_array(
              'wheelchair-accessible', 'step-free-entrance', 'accessible-restroom', 'accessible-parking')),
            jsonb_build_array(
              jsonb_build_object('slug', 'wheelchair-accessible', 'quote', 'step-free throughout, all areas accessible to wheelchair users (search excerpt)', 'source', v_access),
              jsonb_build_object('slug', 'step-free-entrance', 'quote', 'Rollstuhlgerechter Eingang: ja', 'source', v_gmaps),
              jsonb_build_object('slug', 'accessible-restroom', 'quote', 'our accessible toilet is not to Changing Places standards', 'source', v_access),
              jsonb_build_object('slug', 'accessible-parking', 'quote', 'Rollstuhlgerechter Parkplatz: ja', 'source', v_gmaps)),
            0.9, 'manual:website', 'open');
  end if;

  -- 3. together krefeld
  if v_krefeld is null then
    raise notice 'krefeld: city row absent, together krefeld skipped';
  elsif not exists (select 1 from public.venues
                     where duplicate_of_id is null
                       and (slug = 'together-krefeld'
                            or lower(name) = 'together krefeld'
                            or (city_id = v_krefeld and website ~* 'together-virtuell\.de'))) then
    insert into public.venues (name, slug, category, address, postal_code, city, city_id, country, country_id,
                               phone, website, email, description, tags, data_source)
    values ('together krefeld', 'together-krefeld', 'community_center',
            'Neue Linner Str. 61', '47799', 'Krefeld', v_krefeld, 'DE', v_krefeld_co,
            '+4921514496930', 'https://together-virtuell.de/', 'krefeld@together-virtuell.de',
            'Youth centre for lesbian, gay, bi, pan, trans and inter people aged 14 to 26 and their friends.',
            array['community-center', 'queer-youth', 'queer-friendly'], 'manual')
    returning id into v_tog;

    insert into public.entity_review_queue
      (entity_type, entity_id, field, proposed_value, citations, confidence, model, status)
    values ('venue', v_tog, 'accessibility_attributes',
            jsonb_build_object('value', jsonb_build_array(
              'step-free-entrance', 'accessible-restroom', 'accessible-seating', 'gender-neutral-restroom')),
            jsonb_build_array(
              jsonb_build_object('slug', 'step-free-entrance', 'quote', 'Rollstuhlgerechter Eingang: ja', 'source', v_gmaps),
              jsonb_build_object('slug', 'accessible-restroom', 'quote', 'Rollstuhlgerechtes WC: ja', 'source', v_gmaps),
              jsonb_build_object('slug', 'accessible-seating', 'quote', 'Rollstuhlgerechte Sitzgelegenheiten: ja', 'source', v_gmaps),
              jsonb_build_object('slug', 'gender-neutral-restroom', 'quote', 'Unisex-Toilette: ja', 'source', v_gmaps)),
            0.8, 'manual:google-maps-screenshot', 'open');
  end if;
end
$mig$;

do $verify$
begin
  if exists (select 1 from public.cities where slug = 'belfast-gb-kk9r7' and duplicate_of_id is null)
     and not exists (select 1 from public.venues
                      where duplicate_of_id is null
                        and (slug = 'belfast-trans-resource-centre'
                             or website ~* '^(https?://)?(www\.)?belfasttrans\.org\.uk'
                             or name ilike '%trans resource cent%')) then
    raise exception 'belfast: Trans Resource Centre missing after insert';
  end if;
  if exists (select 1 from public.cities where slug = 'krefeld' and duplicate_of_id is null)
     and not exists (select 1 from public.venues v join public.cities c on c.id = v.city_id
                      where v.duplicate_of_id is null
                        and (v.slug = 'together-krefeld' or lower(v.name) = 'together krefeld'
                             or (c.slug = 'krefeld' and v.website ~* 'together-virtuell\.de'))) then
    raise exception 'krefeld: together krefeld missing after insert';
  end if;
  if exists (select 1 from public.venues
              where id = '0e6725c3-624d-4de2-bff3-ce3c7b91dda8' and duplicate_of_id is null
                and (nullif(btrim(phone), '') is null or nullif(btrim(website), '') is null)) then
    raise exception 'belfast: The Rainbow Project still lacks phone or website';
  end if;
end
$verify$;
