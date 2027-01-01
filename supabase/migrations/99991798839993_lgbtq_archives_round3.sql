-- Third pass on LGBTQ archives and museums (after 99991798823006 and
-- 99991798830552). Sources checked 2027-01-01: Wikidata museums, archives and
-- libraries whose main subject (P921) is LGBTQ, and the members of the
-- LGBTQ-museums-and-archives category in every other Wikipedia language.
--
-- Venue (1): Madeline Davis GLBT Archives of Western New York. Address from
--   library.buffalostate.edu/archives (E. H. Butler Library, Room 218).
-- Organizations (5): no address confirmed by the institution.
-- Not added: Anarchivo sida (an exhibition), Schweizerisches Sozialarchiv
--   (general archive; the Swiss Gay Archives it holds are already listed),
--   Daniel Guérin collection (single collection in a library).

do $mig$
declare
  r record;
  v_city uuid;
  v_country uuid;
begin
  perform set_config('app.actor', 'migration:99991798839993_lgbtq_archives_round3', true);

  select c.id, c.country_id into v_city, v_country
    from public.cities c join public.countries co on co.id = c.country_id
   where c.duplicate_of_id is null and co.code = 'US' and lower(c.name) = 'buffalo'
   order by (c.region_name = 'New York') desc nulls last
   limit 1;
  if v_city is null then
    raise notice 'Buffalo city row absent, Madeline Davis archive skipped';
  elsif not exists (select 1 from public.venues
                     where duplicate_of_id is null
                       and (slug = 'madeline-davis-glbt-archives-buffalo' or lower(name) like '%madeline davis%')) then
    begin
      insert into public.venues (name, slug, category, address, postal_code, city, city_id, country, country_id,
                                 latitude, longitude, website, phone, description, tags, data_source)
      values ('Madeline Davis GLBT Archives of Western New York', 'madeline-davis-glbt-archives-buffalo', 'other',
              'E. H. Butler Library, Room 218, 1300 Elmwood Ave', '14222', 'Buffalo', v_city, 'US', v_country,
              42.9336, -78.8821, 'http://digitalcommons.buffalostate.edu/mdaviscollection/', '+17168786308',
              'Archive of LGBTQ communities in Western New York and Southern Ontario, held by SUNY Buffalo State '
           || 'Archives & Special Collections. Founded 2001.',
              array['queer-friendly'], 'manual');
    exception when unique_violation then
      raise notice 'Madeline Davis archive: matching content already exists, skipped (%)', sqlerrm;
    end;
  end if;

  for r in
    select * from (values
      ('Lesbisch Archief Nijmegen', 'lesbisch-archief-nijmegen', 'Nijmegen', 'NL',
       'https://lanijmegen.nl/', 'Lesbian archive in Nijmegen, founded 1982.', '%lesbisch archief%'),
      ('Rosa Kwir', 'rosa-kwir', null, 'MT',
       'https://www.rosa-kwir.com', 'Queer archive and project space in Malta, virtual and physical.', '%rosa kwir%'),
      ('Queer Archives Institute', 'queer-archives-institute', 'Warsaw', 'PL',
       'http://queerarchivesinstitute.org/', 'Collection of queer archival material, based in Warsaw, started 2015.', '%queer archives institute%'),
      ('Museu Transgênero de História e Arte', 'museu-transgenero-de-historia-e-arte', null, 'BR',
       'https://mutha.com.br/', 'Museum of trans history and art in Brazil (MUTHA), founded 2020.', '%museu transg%'),
      ('Diversx', 'diversx-aguascalientes', 'Aguascalientes', 'MX',
       'https://diversxmx.wixsite.com/diversx', 'LGBT+ art laboratory in Aguascalientes, founded 2018.', 'diversx%')
    ) t(name, slug, city, cc, website, description, pat)
  loop
    v_city := null;
    select co.id into v_country from public.countries co where co.code = r.cc;
    if r.city is not null then
      select c.id into v_city from public.cities c
       where c.duplicate_of_id is null and c.country_id = v_country and lower(c.name) = lower(r.city)
       limit 1;
    end if;
    if exists (select 1 from public.organizations
                where duplicate_of_id is null and (slug = r.slug or lower(name) like r.pat)) then
      raise notice 'organization %: already present, skipped', r.name;
      continue;
    end if;
    begin
      insert into public.organizations (name, slug, description, website, roles, city_id, country_id, linkage_disposition)
      values (r.name, r.slug, r.description, r.website, array['community'], v_city, v_country, 'standalone');
    exception when unique_violation then
      raise notice 'organization %: matching content already exists, skipped (%)', r.name, sqlerrm;
    end;
  end loop;
end
$mig$;
