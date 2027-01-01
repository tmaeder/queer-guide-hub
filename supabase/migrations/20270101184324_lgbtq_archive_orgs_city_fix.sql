-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20270101184324 with no repo file — the signature of
-- MCP `apply_migration`, which stamps a version and commits nothing. An applied
-- version with no file fails migration-versions on every PR in the repo and
-- makes `db push` refuse to run.
--
-- Reconstructed from `schema_migrations.statements`, which holds the PARSED
-- statements: trailing semicolons are stripped (re-added here) and any original
-- comment header is NOT recorded, so the reasoning that accompanied this
-- migration is lost. Verified by md5 against a server-computed digest.
--
-- Never re-run: `db push` matches on version and skips an applied one. The file
-- exists so history is complete and a rebuild from zero works.
-- Follow-up to 99991798823006: 13 LGBTQ archive/museum organizations imported
-- from Wikipedia on 2027-01-01 13:56 UTC carry no city. Cities are taken from
-- each article (Wikidata P131 / lead sentence). National LGBT Museum has no
-- city (proposed, national scope) and only gets its country.
--
-- Faerie Playhouse: its own site says the house "is a private residence and
-- not open to the public at this time"; the imported description called it a
-- museum with no such note. The sentence is appended; nothing else changes.
--
-- Only NULL city_id / country_id are filled, so a later correction is kept.

do $mig$
declare
  r record;
  v_city uuid;
  v_country uuid;
begin
  perform set_config('app.actor', 'migration:99991798824226_lgbtq_archive_orgs_city_fix', true);

  for r in
    select * from (values
      ('american-lgbtq-museum',                   'New York',     'US', 'New York'),
      ('archivo-de-la-memoria-trans',             'Buenos Aires', 'AR', 'Autonomous City of Buenos Aires'),
      ('bc-gay-and-lesbian-archives',             'Vancouver',    'CA', 'British Columbia'),
      ('digital-transgender-archive',             'Worcester',    'US', 'Massachusetts'),
      ('faerie-playhouse',                        'New Orleans',  'US', 'Louisiana'),
      ('gulf-coast-archive-and-museum',           'Houston',      'US', 'Texas'),
      ('lgbtq-history-museum-of-central-florida', 'Orlando',      'US', 'Florida'),
      ('lgbtq-sports-hall-of-fame',               'Chicago',      'US', 'Illinois'),
      ('q-hall-of-fame-canada',                   'Vancouver',    'CA', 'British Columbia'),
      ('queer-zine-archive-project',              'Milwaukee',    'US', 'Wisconsin'),
      ('sexual-minorities-archive',               'Holyoke',      'US', 'Massachusetts'),
      ('tucson-gay-museum',                       'Tucson',       'US', 'Arizona'),
      ('national-lgbt-museum',                    null,           'US', null)
    ) t(slug, city, cc, region)
  loop
    v_city := null;
    select co.id into v_country from public.countries co where co.code = r.cc;
    if r.city is not null then
      select c.id into v_city
        from public.cities c
       where c.duplicate_of_id is null and c.country_id = v_country
         and lower(c.name) = lower(r.city) and c.region_name = r.region
       limit 1;
      if v_city is null then
        raise notice '%: city % (%) not found, city left empty', r.slug, r.city, r.region;
      end if;
    end if;

    update public.organizations
       set city_id    = coalesce(city_id, v_city),
           country_id = coalesce(country_id, v_country)
     where slug = r.slug and duplicate_of_id is null
       and ((city_id is null and v_city is not null) or (country_id is null and v_country is not null));
  end loop;

  update public.organizations
     set description = description || ' The house is a private residence and not open to the public.'
   where slug = 'faerie-playhouse' and duplicate_of_id is null
     and description is not null
     and description not ilike '%not open to the public%';
end
$mig$;

do $verify$
begin
  if exists (select 1 from public.organizations
              where slug = 'faerie-playhouse' and duplicate_of_id is null
                and (address is not null or latitude is not null)) then
    raise exception 'faerie-playhouse: private residence carries a location';
  end if;
end
$verify$;;
