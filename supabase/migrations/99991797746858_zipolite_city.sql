-- Zipolite (Oaxaca, MX) as a city, and the venues that belong to it.
--
-- `cities` had no Zipolite row, so every Zipolite venue carried city_id NULL:
-- it appeared on no city page and had no timezone, so no "open now" either.
-- Found 2026-12-19 while checking ChiZme from a Google Maps listing.
--
-- New row:
--   name/slug   Zipolite / zipolite (slug checked free)
--   region      Oaxaca
--   timezone    America/Mexico_City (Oaxaca keeps Central time, no DST)
--   coords      15.663868, -96.520623: the mean of the 15 Zipolite venues
--               that carry coordinates, the convention of
--               99991795171347_city_official_forms_other_countries
--   wikidata    left NULL; city_qid_gap_link resolves it, a guessed QID is
--               worse than none
-- It is a locality of the municipality of San Pedro Pochutla, as is
-- Puerto Ángel, which already has its own row.
--
-- Linked to it (city_id + city text):
--   - the 16 venues whose city text is "Zipolite" (every address names
--     Playa Zipolite; all lie on a 1.5 km strip, 15.662-15.665 N,
--     96.513-96.528 W)
--   - "Zipolite" (beach) and "Hotel Nude", filed under the non-existent city
--     "San Pedro Pochutla", both inside that strip
--   - "Playa Zipolite", linked to Puerto Ángel, at 15.662 N 96.513 W
--   - "Playa del Amor", linked to Alvarado, VERACRUZ, ~600 km away, while its
--     own address reads "Paseo de Playa del Amor, Zipolite": a namesake
--     mislink
-- Then the beach duplicate: "Zipolite" (11c5a8d2, outdoor, generated stub
-- description) and "Playa Zipolite" (e8d50598, subtype nude-beach, a real
-- description) came from the same nude-places import on 2026-06-13 and lie
-- 728 m apart on the same 1.5 km beach. The source listed the place once as a
-- destination and once as the beach; the place is now the city row above.
-- "Zipolite" is merged into "Playa Zipolite" (reversible with
-- unmerge_venues), and its beach-access amenity is carried over.
-- "Playa del Amor" is a separate cove at the east end and stays its own row.
--
-- Palapa de Tony (new venue), from its Google Maps listing (screenshots sent
-- 2026-12-19): "the first bar down the stairs to Playa del Amor in
-- Zipolite"; C. Playa del Amor, 70902 Playa Zipolite; +52 951 350 8700; plus
-- code 7675MF6R+27 -> 15.660063, -96.509312; beer, cocktails, spirits, food.
-- No queer tag: the listing carries no LGBTQ+ attribute, and the beach's
-- reputation is not the bar's.
--
-- Playa del Amor had two live rows: 61df7cb1 (tripadvisor, no coordinates,
-- linked to Alvarado, Veracruz) and fdecb936 (gays-cruising, geocoded to
-- 15.66159, -96.50964, linked to Puerto Ángel, its own description saying
-- "in Zipolite"). 173 m from the bar at its stairs. 61df7cb1 is merged into
-- fdecb936, which is linked to Zipolite.
--
-- Puerto Ángel's coordinates were a beach, not the town. The row was created
-- on 2026-10-12 by the venue geocoder (data_source nominatim-geocode) and
-- sits at 15.66001, -96.50928: 7 m from Palapa de Tony and 180 m from Playa
-- del Amor, 2.2 km west of the town. The gazetteer this repo already uses
-- (dr5hn countries-states-cities, GeoNames-derived) places Puerto Ángel,
-- Oaxaca at 15.66898, -96.49095. Corrected, guarded on the exact old value,
-- the old point kept in field_provenance.
--
-- "Chizme Bar" (c2339f63) is not linked here: it is merged into ChiZme by
-- 99991797688634.
--
-- Every link is guarded on the row still having the value this file found,
-- so a later human correction wins.

do $$
declare
  v_mx   uuid;
  v_city uuid;
begin
  perform set_config('app.actor', 'migration:99991797746858_zipolite_city', true);

  select country_id into v_mx
    from public.cities where id = 'b774742d-fd43-4a3f-8ec8-cf2b827e2169';  -- Puerto Ángel, MX
  if v_mx is null then
    raise notice 'zipolite: Puerto Ángel absent, cannot resolve Mexico; nothing to do';
    return;
  end if;

  select id into v_city from public.cities
   where country_id = v_mx and lower(name) = 'zipolite' and duplicate_of_id is null
   limit 1;

  if v_city is null then
    insert into public.cities (name, slug, country_id, region_name, timezone, latitude, longitude,
                               data_source, needs_attention, seo_indexable, field_provenance,
                               last_synced_at, created_at, updated_at)
    values ('Zipolite', 'zipolite', v_mx, 'Oaxaca', 'America/Mexico_City', 15.663868, -96.520623,
            'migration:zipolite_city', true, true,
            jsonb_build_object('city_resolve', jsonb_build_object(
              'action', 'created', 'source', 'migration:99991797746858_zipolite_city',
              'reason', 'venues at Playa Zipolite had no city row; coordinates are the mean of those venues',
              'at', now())),
            now(), now(), now())
    returning id into v_city;
  end if;

  -- The 16 venues whose city text already says Zipolite.
  update public.venues
     set city_id = v_city, city = 'Zipolite'
   where id in ('103a4b5d-2d58-44b3-88c1-ae4a22d1cfbc','11b48bd0-89a9-4b6a-9f82-a6c7350f9484',
                '6fa188f3-ce6a-40b1-b210-72c27ab8424d','bb8eaca6-2691-4142-af24-c04d67bb2204',
                'a90f2872-64e6-437b-a7df-2d9ddf4c3bd7','1600f752-cbbd-44c0-ae2a-ab1fec6b2c47',
                'bf9f5b7e-102d-490f-9844-02d82b81a49f','177ba9ec-3976-42d5-ab5d-f8c2be3d942d',
                '891d7a5b-d92d-496a-995e-25b7a709bf04','2bfbdf64-896f-4a30-96e0-5c3507650ccf',
                'c39d3f6e-98de-415e-9515-e561a71a6728','e7a5b230-a1d1-4b51-9800-bd4ac64ccebc',
                'f74080b5-0fd0-4a9c-b452-f344824f2fdd','fd575417-d1fa-47be-a89d-f8809df0393e',
                '1f8d15c5-2843-49a5-a828-3841a276812c','2153c0e0-edec-406a-b139-5b87ec70e539')
     and city_id is null
     and duplicate_of_id is null;

  -- Filed under "San Pedro Pochutla" (no such city row): the beach and Hotel Nude.
  update public.venues
     set city_id = v_city, city = 'Zipolite'
   where id in ('11c5a8d2-c0f9-4323-b185-c92f3d3c85ff', 'efa8a60e-2354-4acf-9693-fcded1b40815')
     and city_id is null and city = 'San Pedro Pochutla'
     and duplicate_of_id is null;

  -- Playa Zipolite, linked to Puerto Ángel.
  update public.venues
     set city_id = v_city, city = 'Zipolite'
   where id = 'e8d50598-5934-4700-95b4-14c0e589639b'
     and city_id = 'b774742d-fd43-4a3f-8ec8-cf2b827e2169'
     and duplicate_of_id is null;

  -- Playa del Amor, linked to Alvarado, Veracruz by name.
  update public.venues
     set city_id = v_city, city = 'Zipolite'
   where id = '61df7cb1-7a43-4409-8ce1-161484dcde0c'
     and city_id = '09bec479-2d59-4006-bfea-16ef966ae473'
     and address ilike '%Zipolite%'
     and duplicate_of_id is null;

  -- Palapa de Tony, new.
  insert into public.venues (name, slug, category, address, postal_code, city, city_id, country, country_id,
                             latitude, longitude, phone, description, amenities, data_source)
  select 'Palapa de Tony', 'palapa-de-tony-zipolite', 'bar', 'C. Playa del Amor, Playa Zipolite', '70902',
         'Zipolite', v_city, 'MX', v_mx, 15.660063, -96.509312, '+529513508700',
         'Beach bar at the top of the stairs down to Playa del Amor in Zipolite, '
         || 'serving beer, cocktails, spirits and food.',
         array['beer','cocktails','food-service'], 'manual'
   where not exists (select 1 from public.venues
                      where slug = 'palapa-de-tony-zipolite' or phone = '+529513508700');

  -- Playa del Amor: two rows for one cove; keep the geocoded one.
  update public.venues
     set city_id = v_city, city = 'Zipolite'
   where id = 'fdecb936-76c3-40e3-b28e-b61aceec5279'
     and city_id = 'b774742d-fd43-4a3f-8ec8-cf2b827e2169'
     and duplicate_of_id is null;

  if exists (select 1 from public.venues where id = 'fdecb936-76c3-40e3-b28e-b61aceec5279' and duplicate_of_id is null)
     and exists (select 1 from public.venues where id = '61df7cb1-7a43-4409-8ce1-161484dcde0c' and duplicate_of_id is null) then
    perform public.merge_venues('fdecb936-76c3-40e3-b28e-b61aceec5279', '61df7cb1-7a43-4409-8ce1-161484dcde0c');
  end if;

  -- Puerto Ángel: town coordinates instead of a beach point.
  update public.cities
     set latitude = 15.66898, longitude = -96.49095,
         field_provenance = coalesce(field_provenance, '{}'::jsonb)
           || jsonb_build_object('coordinates_corrected', jsonb_build_object(
                'by', 'migration:99991797746858',
                'from', jsonb_build_array(15.66000843, -96.50928497),
                'source', 'dr5hn countries-states-cities (GeoNames-derived): Puerto Ángel, Oaxaca',
                'reason', 'geocoder had stored a point on Playa del Amor, 2.2 km west of the town',
                'at', now()))
   where id = 'b774742d-fd43-4a3f-8ec8-cf2b827e2169'
     and latitude = 15.66000843 and longitude = -96.50928497;

  -- The beach duplicate.
  if exists (select 1 from public.venues where id = 'e8d50598-5934-4700-95b4-14c0e589639b' and duplicate_of_id is null)
     and exists (select 1 from public.venues where id = '11c5a8d2-c0f9-4323-b185-c92f3d3c85ff' and duplicate_of_id is null) then
    update public.venues
       set amenities = array(select distinct unnest(coalesce(amenities, '{}') || array['beach-access']) order by 1)
     where id = 'e8d50598-5934-4700-95b4-14c0e589639b'
       and not (coalesce(amenities, '{}') @> array['beach-access']);

    perform public.merge_venues('e8d50598-5934-4700-95b4-14c0e589639b', '11c5a8d2-c0f9-4323-b185-c92f3d3c85ff');
  end if;
end
$$;

do $verify$
declare
  v_city uuid;
  v_n    int;
begin
  if not exists (select 1 from public.cities where id = 'b774742d-fd43-4a3f-8ec8-cf2b827e2169') then
    return;
  end if;

  select c.id into v_city
    from public.cities c
    join public.cities pa on pa.id = 'b774742d-fd43-4a3f-8ec8-cf2b827e2169'
   where c.country_id = pa.country_id and lower(c.name) = 'zipolite' and c.duplicate_of_id is null;
  if v_city is null then
    raise exception 'zipolite: city row missing';
  end if;

  -- Scoped to the rows this file links, never corpus-wide: a new import
  -- arriving with city text "Zipolite" before this applies must not abort
  -- db push for the whole repository.
  select count(*) into v_n from public.venues
   where id in ('103a4b5d-2d58-44b3-88c1-ae4a22d1cfbc','11b48bd0-89a9-4b6a-9f82-a6c7350f9484',
                '6fa188f3-ce6a-40b1-b210-72c27ab8424d','bb8eaca6-2691-4142-af24-c04d67bb2204',
                'a90f2872-64e6-437b-a7df-2d9ddf4c3bd7','1600f752-cbbd-44c0-ae2a-ab1fec6b2c47',
                'bf9f5b7e-102d-490f-9844-02d82b81a49f','177ba9ec-3976-42d5-ab5d-f8c2be3d942d',
                '891d7a5b-d92d-496a-995e-25b7a709bf04','2bfbdf64-896f-4a30-96e0-5c3507650ccf',
                'c39d3f6e-98de-415e-9515-e561a71a6728','e7a5b230-a1d1-4b51-9800-bd4ac64ccebc',
                'f74080b5-0fd0-4a9c-b452-f344824f2fdd','fd575417-d1fa-47be-a89d-f8809df0393e',
                '1f8d15c5-2843-49a5-a828-3841a276812c','2153c0e0-edec-406a-b139-5b87ec70e539',
                '11c5a8d2-c0f9-4323-b185-c92f3d3c85ff','efa8a60e-2354-4acf-9693-fcded1b40815')
     and duplicate_of_id is null
     and city_id is null;
  if v_n > 0 then
    raise exception 'zipolite: % venue(s) this file links still have no city_id', v_n;
  end if;

  if exists (select 1 from public.venues where id = 'e8d50598-5934-4700-95b4-14c0e589639b' and duplicate_of_id is null)
     and exists (select 1 from public.venues where id = '11c5a8d2-c0f9-4323-b185-c92f3d3c85ff' and duplicate_of_id is null) then
    raise exception 'zipolite: beach duplicate still live';
  end if;

  if not exists (select 1 from public.venues
                  where (slug = 'palapa-de-tony-zipolite' or phone = '+529513508700')
                    and duplicate_of_id is null) then
    raise exception 'zipolite: Palapa de Tony missing';
  end if;

  if exists (select 1 from public.venues where id = 'fdecb936-76c3-40e3-b28e-b61aceec5279' and duplicate_of_id is null)
     and exists (select 1 from public.venues where id = '61df7cb1-7a43-4409-8ce1-161484dcde0c' and duplicate_of_id is null) then
    raise exception 'zipolite: Playa del Amor duplicate still live';
  end if;

  if exists (select 1 from public.cities
              where id = 'b774742d-fd43-4a3f-8ec8-cf2b827e2169'
                and latitude = 15.66000843 and longitude = -96.50928497) then
    raise exception 'zipolite: Puerto Ángel still on the beach point';
  end if;

  if exists (select 1 from public.venues
              where id = '61df7cb1-7a43-4409-8ce1-161484dcde0c'
                and city_id = '09bec479-2d59-4006-bfea-16ef966ae473') then
    raise exception 'zipolite: Playa del Amor still linked to Alvarado, Veracruz';
  end if;
end
$verify$;
