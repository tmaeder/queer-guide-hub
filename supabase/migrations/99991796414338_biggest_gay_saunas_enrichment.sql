-- Enrich the ten venues ranked in Pink Ticket Travel's "We rank the world's
-- 10 biggest gay saunas" (Paul Gallant, 2026-10-21):
-- https://www.pinktickettravel.com/Experiences/Dating-and-sex/article/10-biggest-gay-saunas-travel
--
-- What the corpus held before this file, measured on prod 2026-12-04:
--   * 9 of 10 existed, most of them several times over: Boiler x3, Hotel Chilli
--     x3 (two rows still under the old 269 Chilli Pepper name), FLEX Cleveland
--     x2, Pink Beach x2 (one filed as an outdoor "beach" from the company name
--     "Pink Beach S.A."), The Club Fort Lauderdale x2, Deutsche Eiche Sauna x2
--     (one under the English translation "Bathhouse German Oak"), Stargayte x2.
--     Every merged pair shares the street address AND a phone or website, and
--     sits within 60 m, except Deutsche Eiche Sauna, whose stored point was
--     315 m off Reichenbachstrasse 13; it takes the twin's corrected point.
--     The earlier machine rejections of the Boiler pairs ("not identity
--     evidence") were made on name tokens alone; the shared phone is the
--     evidence they lacked.
--   * Clubsauna Stargayte was filed under Ferropolis (a museum town 60 km
--     away) with Ferropolis' postal code; its coordinates were Leipzig's.
--   * Boiler's website ended in a stray double quote.
--   * Chill Out Bangkok (opened 2026) did not exist. Address and point are
--     from gayplaces.co; the venue is also on its own Instagram and in a
--     walkthrough video.
--
-- Floor areas and locker/cabin counts are the article's own estimates and are
-- written as "about". No row in this file is category cruising, so no merge
-- drops a safety-gated row (the 2026-10-13 cruising-merge finding).
-- Merges go through merge_venues, which records reparenting (schema:1), so
-- unmerge_venues(audit_id) reverses each one.

select set_config('app.actor', 'migration:biggest_gay_saunas_enrichment', false);

do $merge$
declare r record;
begin
  for r in
    select * from (values
      -- keep                                  drop
      (1,'a2d5c3e4-bdce-4f9e-8739-3481037fc85f'::uuid,'c2d91c92-a37c-4d79-8b7f-ef7e3b962fc6'::uuid), -- FLEX Cleveland
      (2,'2e93de0c-e0ab-400a-9f1b-5690a4fce27d','2b3fc322-d408-4340-b603-079f9a306afe'),             -- Stargayte
      (3,'7f3db2e6-1cde-47dc-ac28-d7d4f9f9cf38','b3c1ee6a-00fd-4c71-9e8e-4399944b4856'),             -- Hotel Chilli
      (4,'7f3db2e6-1cde-47dc-ac28-d7d4f9f9cf38','b438473e-bd93-410b-b1b6-3f019a1a3ffb'),             -- Hotel Chilli
      (5,'ae04d1d7-fbf5-47ca-8635-11cf2a33c271','c6d56c80-1bef-4628-a5f4-18f41530306a'),             -- Pink Beach
      (6,'59421be9-8dde-4bad-bc0f-102987fbe6cf','c220fd41-f837-4651-98c8-2b489f1cc9a1'),             -- Deutsche Eiche Sauna
      (7,'804ca587-74eb-4533-9e85-4190ff4362e4','c266edda-7e56-4921-bf0a-a855c789977f'),             -- Boiler
      (8,'804ca587-74eb-4533-9e85-4190ff4362e4','995380e6-587a-44ad-a0f1-06b85bdc4b78'),             -- Boiler
      (9,'32be192b-5f12-4ec9-9d62-81f65f5b1791','34ab9abe-1778-4a17-a529-8801ccfb2ad7')              -- The Club FTL
    ) t(n, keep_id, drop_id) order by n
  loop
    -- Soft precondition: a pair another session already merged is skipped.
    if exists (select 1 from public.venues where id = r.drop_id and duplicate_of_id is null)
       and exists (select 1 from public.venues where id = r.keep_id and duplicate_of_id is null) then
      perform public.merge_venues(r.keep_id, r.drop_id);
    end if;
  end loop;
end
$merge$;

with e(id, name, category, address, postal_code, website, description, add_amenities) as (values
  ('a2d5c3e4-bdce-4f9e-8739-3481037fc85f'::uuid, null::text, null::text, null::text, null::text,
   'https://www.flexspas.com/cleveland',
   'Gay bathhouse in a 1939 Art Deco building that once served as Cleveland''s Greyhound bus station, part of the four-location FLEX chain. About 4,600 m² with more than 400 lockers and 60 rooms, an outdoor heated pool, a sun deck and a gym. Also has hotel rooms, a bar, a restaurant and its own club, Mean Bull.',
   array['pool','lockers','private-cabins']),
  ('f464937c-6267-4b33-b79f-9fdbcf6edef8', null, null, '62 Boulevard de Sébastopol', null, null,
   'Gay sauna on Boulevard de Sébastopol, open since 2004, with Indian, Bollywood-style decor. About 3,000 m² on three floors: an indoor swimming pool, gym, dry saunas, steam rooms and a bar-restaurant, plus more than 400 lockers, 80 private cabins and 36 hotel rooms. Takes over 2,000 guests on a weekend; the crowd skews younger and includes many tourists.',
   array['pool','steam-room','lockers','private-cabins','food-service']),
  ('2e93de0c-e0ab-400a-9f1b-5690a4fce27d', null, null, 'Otto-Schill-Straße 10', '04109', 'https://stargayte.de/en/',
   'Gay club sauna in Leipzig, open since 1997. About 2,500 m² on two floors with a Finnish sauna, wet sauna, infrared sauna, steam rooms, whirlpools and a darkroom labyrinth; about 300 lockers but few lockable rooms. Admission has no time limit; towels and sandals cost extra. Known for long-serving staff.',
   array['steam-room','hot-tub','darkroom','lockers']),
  ('7f3db2e6-1cde-47dc-ac28-d7d4f9f9cf38', null, 'sauna', 'Largo do Arouche 610, Santa Cecília', null, null,
   'Men-only gay sauna and hotel on Largo do Arouche, formerly 269 Chilli Pepper Single Hotel. About 2,300 m² with three pools, dry and steam saunas, a gym, a cinema and cruising areas; around 370 lockers and 129 rooms that double as part of the cruising space. The website shows a live count of guests inside.',
   array['pool','steam-room','lockers','private-cabins']),
  ('ae04d1d7-fbf5-47ca-8635-11cf2a33c271', null, null, 'Avenue de Tivoli 7-9', null, 'https://pinkbeach.ch/',
   'Gay sauna on three floors, about 2,000 m², with dry sauna, steam room, cinemas, darkroom, gym, bar and a tropical lounge; about 250 lockers and 50 cabins. Mondays to Wednesdays, and some Thursdays and Saturdays, it is open to guests of all genders and orientations. On quiet nights the space can feel empty.',
   array['steam-room','lockers','private-cabins']),
  ('59421be9-8dde-4bad-bc0f-102987fbe6cf', null, null, 'Reichenbachstraße 13', null, 'https://www.deutsche-eiche.de/sauna/',
   'Gay bathhouse at the back of the historic Hotel Deutsche Eiche, a building from 1864 that Freddie Mercury frequented; enter through the hotel reception. About 1,500 m² on four floors with a maze, a large Finnish sauna, steam rooms and a rooftop terrace over Munich; up to 500 lockers and about 50 cabins.',
   array['steam-room','lockers','private-cabins','garden-terrace']),
  ('804ca587-74eb-4533-9e85-4190ff4362e4', null, null, 'Mehringdamm 34 (inner courtyard)', null, 'https://boiler-berlin.de/en/',
   'Gay sauna in a courtyard at Mehringdamm 34 in Kreuzberg, known for being clean and well run. About 1,500 m² with 350 lockers and 30 cabins. Expect long queues on summer weekends and during Pride and circuit-party weekends.',
   array['lockers','private-cabins']),
  ('32be192b-5f12-4ec9-9d62-81f65f5b1791', null, 'sauna', null, null, 'https://www.clubftl.com/',
   'Gay bathhouse near downtown Fort Lauderdale. About 1,400 m² with around 300 lockers and more than 60 rooms. Much of the space is an outdoor courtyard with a heated pool, hot tub, cabana sun decks and outdoor showers.',
   array['pool','hot-tub','lockers','private-cabins']),
  ('d8c874d8-f8ee-4b08-96c0-04ef1564b2a3', 'Sauna Paraíso', null, null, null, null,
   'Gay sauna in central Madrid built in a Roman-bath style, with stone arches and classic tilework. About 1,400 m² with around 170 lockers and 30 cabins, laid out so it is easy to get lost in. Draws a younger, international crowd and is busiest late on weekend nights.',
   array['lockers','private-cabins'])
)
update public.venues v set
  name          = coalesce(e.name, v.name),
  category      = coalesce(e.category, v.category),
  address       = coalesce(e.address, v.address),
  postal_code   = coalesce(e.postal_code, v.postal_code),
  website       = coalesce(e.website, v.website),
  description   = e.description,
  amenities     = (select array_agg(distinct a order by a) from unnest(coalesce(v.amenities, '{}') || e.add_amenities) a),
  enrichment_status = coalesce(v.enrichment_status, '{}'::jsonb) || jsonb_build_object('pinkticket_biggest_saunas', jsonb_build_object(
    'source', 'https://www.pinktickettravel.com/Experiences/Dating-and-sex/article/10-biggest-gay-saunas-travel',
    'prior_description', v.description, 'at', now()))
from e where v.id = e.id;

-- Stargayte: the canonical row sat in Ferropolis; its point is in Leipzig.
update public.venues set
  city_id = 'f0d632de-b126-498a-94b4-888e4f954392',  -- Leipzig (slug leipzig-de-bjjxj)
  city = 'Leipzig', phone = '+493419614246'
where id = '2e93de0c-e0ab-400a-9f1b-5690a4fce27d';

-- Deutsche Eiche Sauna: take the merged twin's point on Reichenbachstrasse 13.
update public.venues set latitude = 48.13273100, longitude = 11.57637600
where id = '59421be9-8dde-4bad-bc0f-102987fbe6cf';

-- Boiler: phone was stored with a doubled country code on one twin.
update public.venues set phone = '+493057707175'
where id = '804ca587-74eb-4533-9e85-4190ff4362e4';

insert into public.venues (name, slug, category, address, postal_code, city, city_id, latitude, longitude,
                           description, amenities, tags, data_source, enrichment_status)
select 'Chill Out Bangkok', 'chill-out-bangkok', 'sauna',
       '101 Lat Phrao Rd, Khlong Chan, Bang Kapi, Bangkok', '10240', 'Bangkok', c.id, 13.77300090, 100.63109170,
       'Seven-storey gay sauna opened in 2026, a three-minute walk from Lat Phrao 101 station on the MRT Yellow Line, away from the city centre. About 1,500 m² with more than 250 lockers, including large ones for luggage, and 35 cabins, plus a gym, a coworking space and show rooms for about 50 guests. The crowd is mostly Thai; the building is kept very dark.',
       array['lockers','private-cabins'], array['queer-friendly','sauna'], 'pinktickettravel',
       jsonb_build_object('pinkticket_biggest_saunas', jsonb_build_object(
         'source', 'https://www.pinktickettravel.com/Experiences/Dating-and-sex/article/10-biggest-gay-saunas-travel',
         'location_source', 'https://www.gayplaces.co/city/bangkok/sauna/chill-out-bangkok', 'at', now()))
from public.cities c
where c.slug = 'bangkok' and c.duplicate_of_id is null
  and not exists (select 1 from public.venues where slug = 'chill-out-bangkok' or (name ilike 'chill out%' and city_id = c.id));

do $verify$
declare v_bad int;
begin
  -- Hard on the state this file reaches, soft on rows that do not exist (a
  -- fresh or snapshot database may hold only some of them).
  -- P1: no pair whose both sides exist is left with both sides live.
  select count(*) into v_bad
  from (values
    ('a2d5c3e4-bdce-4f9e-8739-3481037fc85f'::uuid,'c2d91c92-a37c-4d79-8b7f-ef7e3b962fc6'::uuid),
    ('2e93de0c-e0ab-400a-9f1b-5690a4fce27d','2b3fc322-d408-4340-b603-079f9a306afe'),
    ('7f3db2e6-1cde-47dc-ac28-d7d4f9f9cf38','b3c1ee6a-00fd-4c71-9e8e-4399944b4856'),
    ('7f3db2e6-1cde-47dc-ac28-d7d4f9f9cf38','b438473e-bd93-410b-b1b6-3f019a1a3ffb'),
    ('ae04d1d7-fbf5-47ca-8635-11cf2a33c271','c6d56c80-1bef-4628-a5f4-18f41530306a'),
    ('59421be9-8dde-4bad-bc0f-102987fbe6cf','c220fd41-f837-4651-98c8-2b489f1cc9a1'),
    ('804ca587-74eb-4533-9e85-4190ff4362e4','c266edda-7e56-4921-bf0a-a855c789977f'),
    ('804ca587-74eb-4533-9e85-4190ff4362e4','995380e6-587a-44ad-a0f1-06b85bdc4b78'),
    ('32be192b-5f12-4ec9-9d62-81f65f5b1791','34ab9abe-1778-4a17-a529-8801ccfb2ad7')
  ) t(keep_id, drop_id)
  join public.venues k on k.id = t.keep_id and k.duplicate_of_id is null
  join public.venues d on d.id = t.drop_id and d.duplicate_of_id is null;
  if v_bad <> 0 then raise exception 'P1 failed: % pairs still both live', v_bad; end if;

  -- P2: every live target row carries the new text and a sauna category.
  select count(*) into v_bad from public.venues where duplicate_of_id is null and id in (
    'a2d5c3e4-bdce-4f9e-8739-3481037fc85f','f464937c-6267-4b33-b79f-9fdbcf6edef8','2e93de0c-e0ab-400a-9f1b-5690a4fce27d',
    '7f3db2e6-1cde-47dc-ac28-d7d4f9f9cf38','ae04d1d7-fbf5-47ca-8635-11cf2a33c271','59421be9-8dde-4bad-bc0f-102987fbe6cf',
    '804ca587-74eb-4533-9e85-4190ff4362e4','32be192b-5f12-4ec9-9d62-81f65f5b1791','d8c874d8-f8ee-4b08-96c0-04ef1564b2a3')
    and (category <> 'sauna' or not (enrichment_status ? 'pinkticket_biggest_saunas'));
  if v_bad <> 0 then raise exception 'P2 failed: % live target rows not enriched', v_bad; end if;

  -- P3: Chill Out Bangkok exists wherever Bangkok does.
  if exists (select 1 from public.cities where slug = 'bangkok' and duplicate_of_id is null)
     and not exists (select 1 from public.venues where slug = 'chill-out-bangkok' and duplicate_of_id is null) then
    raise exception 'P3 failed: Chill Out Bangkok missing';
  end if;

  -- P4: Stargayte, where present, is in Leipzig.
  if exists (select 1 from public.venues where id = '2e93de0c-e0ab-400a-9f1b-5690a4fce27d'
             and city_id is distinct from 'f0d632de-b126-498a-94b4-888e4f954392') then
    raise exception 'P4 failed: Stargayte not in Leipzig';
  end if;
end
$verify$;
