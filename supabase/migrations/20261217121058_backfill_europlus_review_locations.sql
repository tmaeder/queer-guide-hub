set local lock_timeout = '3s';
-- Backfill review proposals from the country heading and explicit city names
-- in the Europlus directory. Broad regions and multi-city names stay unresolved.
-- Keep publication and the original source payload unchanged.

with country_labels(label, code) as (
  values
    ('AUSTRIA', 'AT'),
    ('BELGIUM', 'BE'),
    ('BRAZIL', 'BR'),
    ('BULGARIA', 'BG'),
    ('CANADA', 'CA'),
    ('DENMARK', 'DK'),
    ('ENGLAND', 'GB'),
    ('FRANCE', 'FR'),
    ('GERMANY', 'DE'),
    ('HUNGARY', 'HU'),
    ('IRELAND', 'IE'),
    ('ISRAEL', 'IL'),
    ('ITALY', 'IT'),
    ('LUXEMBOURG', 'LU'),
    ('MEXICO', 'MX'),
    ('NORWAY', 'NO'),
    ('PANAMA', 'PA'),
    ('PERU', 'PE'),
    ('PORTUGAL', 'PT'),
    ('RUSSIA', 'RU'),
    ('SPAIN', 'ES'),
    ('SWEDEN', 'SE'),
    ('SWITZERLAND', 'CH'),
    ('THE NETHERLANDS', 'NL'),
    ('USA', 'US')
), title_cities(code, name, city) as (
  values
    ('AT', 'Gear club vienna', 'Vienna'),
    ('AT', 'Vienna Fetish Pubcrawl', 'Vienna'),
    ('CA', 'BLUF Montreal', 'Montreal'),
    ('CA', 'BLUF Ottawa', 'Ottawa'),
    ('CA', 'Toronto Rubbermen', 'Toronto'),
    ('CA', 'Vancouver Rubbermen', 'Vancouver'),
    ('GB', 'Birmingham Rubber Social', 'Birmingham'),
    ('GB', 'Birmingham Skinz Social', 'Birmingham'),
    ('GB', 'Birmingham Sportwear Men', 'Birmingham'),
    ('GB', 'BLUF London', 'London'),
    ('GB', 'Recon / London Fetish week', 'London'),
    ('GB', 'The Leather Social - London', 'London'),
    ('GB', 'Leathermen South - Brighton', 'Brighton'),
    ('GB', 'Leeds Leather dykes', 'Leeds'),
    ('GB', 'Manchester Doffy Weekend', 'Manchester'),
    ('GB', 'Notthingham Leather', 'Nottingham'),
    ('GB', 'Oxford Leather Social', 'Oxford'),
    ('FR', 'Evidence Nice', 'Nice'),
    ('FR', 'Free Fetish Nice', 'Nice'),
    ('FR', 'Exultaric Lille', 'Lille'),
    ('FR', 'Fetish Lyon', 'Lyon'),
    ('FR', 'Thinkink Lyon', 'Lyon'),
    ('FR', 'Fetish Social Paris', 'Paris'),
    ('DE', '* Chill and Bark Essen', 'Essen'),
    ('DE', '* Gear and Friends Düsseldorf', 'Düsseldorf'),
    ('DE', '*Dortmunder Wuff', 'Dortmund'),
    ('DE', 'Bielefeld Leather Social', 'Bielefeld'),
    ('DE', 'BLUF Dresden', 'Dresden'),
    ('DE', 'Fetish Men Dresden', 'Dresden'),
    ('DE', 'Puppy Stammtisch Dresden', 'Dresden'),
    ('DE', 'BLUF Munich', 'Munich'),
    ('DE', 'MLC München', 'Munich'),
    ('DE', 'Leather and Friends Lübeck', 'Lübeck'),
    ('DE', 'Leather Social Cologne', 'Cologne'),
    ('DE', 'Puppy Cologne', 'Cologne'),
    ('DE', 'Leguan Hannover', 'Hanover'),
    ('DE', 'Male.space (/Berlin Cigar men)', 'Berlin'),
    ('DE', 'Old Guard Berlin', 'Berlin'),
    ('DE', 'NLC Nuremberg', 'Nuremberg'),
    ('DE', 'Rostocker Steppenbrand', 'Rostock'),
    ('DE', 'Tauwerk e.V. - Rostock', 'Rostock'),
    ('DE', 'Thüringen TLC Erfurt', 'Erfurt'),
    ('IE', 'Bark and Bone Dublin', 'Dublin'),
    ('IE', 'Dublin Leather dykes', 'Dublin'),
    ('IT', 'BLUF Roma', 'Rome'),
    ('IT', 'Leather Club Roma', 'Rome'),
    ('IT', 'Fetish Social Padua', 'Padua'),
    ('IT', 'Social Fetish Torino', 'Turin'),
    ('RU', 'SPBL Club - Saint Petersburg', 'Saint Petersburg'),
    ('ES', 'Copas en Cuero Torremolinos', 'Torremolinos'),
    ('ES', 'Montera Leather Meeting Barcelona', 'Barcelona'),
    ('SE', 'SLM Stockholm', 'Stockholm'),
    ('CH', 'Leather & Fetish Zurich', 'Zurich'),
    ('CH', 'Meet and Bark Bern', 'Bern'),
    ('NL', 'Fetish Pride Amsterdam', 'Amsterdam'),
    ('NL', 'MS Amsterdam', 'Amsterdam'),
    ('NL', 'Tekhnicolour AMS puppy collective', 'Amsterdam'),
    ('US', 'Avatar Club Los Angeles', 'Los Angeles'),
    ('US', 'Black and Tans (LA)', 'Los Angeles'),
    ('US', 'Oedipus Motorcycle Club (LA)', 'Los Angeles'),
    ('US', 'Satyrs Motorcycle Club of Los Angeles', 'Los Angeles'),
    ('US', 'Barons of Steel (Pittshburgh)', 'Pittsburgh'),
    ('US', 'BLUF Atlanta', 'Atlanta'),
    ('US', 'BLUF Washington DC', 'Washington, D.C.'),
    ('US', 'Centaur M.C. (DC)', 'Washington, D.C.'),
    ('US', 'Boy State Marauders (Boston)', 'Boston'),
    ('US', 'Riders MC (Boston)', 'Boston'),
    ('US', 'The Wicked PAH (Boston)', 'Boston'),
    ('US', 'CLAW - Cleveland', 'Cleveland'),
    ('US', 'Conductors LL Club (Nashville)', 'Nashville'),
    ('US', 'Empire City MC (NYC)', 'New York'),
    ('US', 'Excelsior MC (NYC)', 'New York'),
    ('US', 'Folsom Street - San Francisco', 'San Francisco'),
    ('US', 'Golden Gate Guards (San Francisco)', 'San Francisco'),
    ('US', 'The 15 Association (San Francisco)', 'San Francisco'),
    ('US', 'IML - Chicago', 'Chicago'),
    ('US', 'MIR - Chicago', 'Chicago'),
    ('US', 'Windy City boys Troop (Chicago)', 'Chicago'),
    ('US', 'Leatherman of Denver', 'Denver'),
    ('US', 'Phoenix boys of Leather', 'Phoenix'),
    ('US', 'San Diego Rubber Men', 'San Diego'),
    ('US', 'Seattle Men in Leather', 'Seattle'),
    ('US', 'Tradesmen (Charlotte)', 'Charlotte')
), candidates as (
  select s.id, s.normalized_data, s.raw_data, location.previous,
         jsonb_strip_nulls(jsonb_build_object(
           'country', case when nullif(btrim(location.previous->>'country'), '') is null
                            and nullif(btrim(location.previous->>'countryCode'), '') is null
                            and nullif(btrim(s.normalized_data->>'country'), '') is null
                           then country.code end,
           'city', case when nullif(btrim(location.previous->>'city'), '') is null
                         and nullif(btrim(s.normalized_data->>'city'), '') is null
                         and upper(coalesce(nullif(btrim(location.previous->>'country'), ''),
                                            nullif(btrim(location.previous->>'countryCode'), ''),
                                            nullif(btrim(s.normalized_data->>'country'), ''),
                                            country.code)) = country.code
                        then city.city end
         )) patch
  from public.ingestion_staging s
  join country_labels country on country.label = upper(btrim(s.raw_data->>'country_label'))
  left join title_cities city on city.code = country.code
    and city.name = s.raw_data->>'name' and city.name = s.normalized_data->>'name'
  cross join lateral (
    select case when jsonb_typeof(s.normalized_data->'location') = 'object'
                then s.normalized_data->'location' else '{}'::jsonb end as previous
  ) location
  where s.source_name = 'europlus-fetish-calendar'
    and s.target_table = 'organizations'
    and s.review_status = 'pending_review'
    and s.disposition = 'pending'
    and s.target_record_id is null
    and jsonb_typeof(s.normalized_data) = 'object'
    and coalesce(jsonb_typeof(s.normalized_data->'location'), 'null') in ('null', 'object')
), updated as (
  update public.ingestion_staging s
  set normalized_data = jsonb_set(s.normalized_data, '{location}', c.previous || c.patch),
      updated_at = now()
  from candidates c
  where s.id = c.id and c.patch <> '{}'::jsonb
    and s.normalized_data = c.normalized_data and s.raw_data = c.raw_data
    and s.review_status = 'pending_review' and s.disposition = 'pending'
    and s.target_record_id is null
  returning s.id, c.previous, c.patch
), audited as (
  insert into public.ingestion_events(staging_id, stage, new_status, actor, payload)
  select id, 'enrich', 'needs_review', 'europlus-review-location-backfill',
         jsonb_build_object('previous_location', previous, 'location_patch', patch,
                            'evidence', 'source country heading and reviewed organization name')
  from updated
  returning staging_id
)
select count(*) as updated_rows,
       count(*) filter (where patch ? 'country') as countries_filled,
       count(*) filter (where patch ? 'city') as cities_filled
from updated join audited on audited.staging_id = updated.id;
