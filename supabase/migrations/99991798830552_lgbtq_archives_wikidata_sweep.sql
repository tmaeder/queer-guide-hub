-- LGBTQ archives and museums from Wikidata (P31 = LGBT archive Q61710689 or
-- LGBTQ museum Q61710650), checked 2027-01-01 against venues and organizations.
-- 88 non-dissolved items; the ones from the Wikipedia categories were handled
-- in 99991798823006. This adds what was still missing.
--
-- Venues (3): visitor address confirmed on the institution's own site.
--   OUT-TAKES (out-takes.org), Archives lesbiennes du Québec
--   (archiveslesbiennesduquebec.ca/contact), ŠKUC-LL lesbian library
--   (ljudmila.org/lesbo/knjiznica.htm).
-- Organizations (24): no address stored. Either online-only, no public
--   premises, or an address only on Wikidata and not confirmed by the
--   institution (Museum of Transfeminine Art, Claudia Pía Baudracco Library,
--   Dissident Archive, Haifa and Tel Aviv archives, LAGANZ, Paris).
-- Not added: Mémoire des Sexualités and QWIEN (already venues), Cassero
--   documentation centre and Centro Omologie (collections inside Il Cassero
--   and Arcigay Milano, both already venues), Conservatoire des Archives et
--   des Mémoires LGBTQI (no country on Wikidata).
--
-- Duplicates merged (reversible):
--   GALA: 3958a5ca ("Gay and Lesbian Memory in Action (GALA)", filed under
--     Jalpaiguri, India, no address) into 56d6ba70 (GALA Queer Archive,
--     Johannesburg). Same website and phone. Its location is corrected to
--     Johannesburg first, since assert_place_duplicate_country() refuses a
--     merge across countries.
--   Bishopsgate: b558b754 (Hall-Carpenter Archives, no website) into 2b227520
--     (Bishopsgate Institute LGBTQIA+ Archives), same address 230 Bishopsgate.
--     The kept row was filed as 'outdoor' and becomes 'other'.

do $mig$
declare
  r record;
  v_city uuid;
  v_country uuid;
begin
  perform set_config('app.actor', 'migration:99991798830552_lgbtq_archives_wikidata_sweep', true);

  -- 1. Venues
  for r in
    select * from (values
      ('OUT-TAKES – Gli Archivi del sé', 'out-takes-archivi-del-se-bologna',
       'Via Mirasole 31', '40124', 'Bologna', 'IT', 'Emilia-Romagna',
       'https://www.out-takes.org', '+393336608858',
       'Audiovisual archive of LGBTQ+ self-representation: home movies, amateur films and personal video.',
       '%archivi del s%'),
      ('Archives lesbiennes du Québec', 'archives-lesbiennes-du-quebec',
       'Cité-des-Hospitalières, 251 avenue des Pins Ouest', 'H2W 1R6', 'Montreal', 'CA', 'Quebec',
       'https://www.archiveslesbiennesduquebec.ca', null::text,
       'Community archive of lesbian and queer history in Quebec, founded 1983.',
       '%archives lesbiennes%'),
      ('Lezbična knjižnica in arhiv (ŠKUC-LL)', 'lezbicna-knjiznica-skuc-ll-ljubljana',
       'Metelkova ulica 6, 1st floor', '1000', 'Ljubljana', 'SI', 'Ljubljana',
       'http://www.ljudmila.org/lesbo/knjiznica.htm', null,
       'Lesbian Library and Archive of ŠKUC-LL at Metelkova, founded 2001. Lending on Thursday and Friday afternoons.',
       '%lezbi%knji%')
    ) t(name, slug, address, postal_code, city, cc, region, website, phone, description, pat)
  loop
    select c.id, c.country_id into v_city, v_country
      from public.cities c join public.countries co on co.id = c.country_id
     where c.duplicate_of_id is null and co.code = r.cc and lower(c.name) = lower(r.city)
     order by (c.region_name = r.region) desc nulls last
     limit 1;
    if v_city is null then
      raise notice 'venue %: city % absent, skipped', r.name, r.city;
      continue;
    end if;
    if exists (select 1 from public.venues
                where duplicate_of_id is null and (slug = r.slug or lower(name) like r.pat)) then
      raise notice 'venue %: already present, skipped', r.name;
      continue;
    end if;
    begin
      insert into public.venues (name, slug, category, address, postal_code, city, city_id, country, country_id,
                                 website, phone, description, tags, data_source)
      values (r.name, r.slug, 'other', r.address, r.postal_code, r.city, v_city, r.cc, v_country,
              r.website, r.phone, r.description, array['queer-friendly'], 'manual');
    exception when unique_violation then
      raise notice 'venue %: matching content already exists, skipped (%)', r.name, sqlerrm;
    end;
  end loop;

  -- 2. Organizations
  for r in
    select * from (values
      ('Centre d''Archives LGBTQI+ Paris Île-de-France', 'centre-archives-lgbtqi-paris', 'Paris', 'FR',
       'https://archiveslgbtqi.fr/', 'Association building a public LGBTQI+ archive centre for Paris and Île-de-France, founded 2017.', '%archives lgbtqi%'),
      ('Lesbian and Gay Archives of New Zealand', 'lesbian-and-gay-archives-of-new-zealand', 'Wellington', 'NZ',
       'https://www.laganz.org.nz/', 'Archive of lesbian and gay history in New Zealand (LAGANZ), founded 1992.', '%archives of new zealand%'),
      ('The Israeli LGBTQ Pride Archive', 'israeli-lgbtq-pride-archive', 'Tel Aviv', 'IL',
       'https://humanities.tau.ac.il/lgbtqarchive', 'Community archive of LGBTQ history in Israel at Tel Aviv University, founded 2020.', '%israeli lgbtq pride archive%'),
      ('Haifa LGBT History Project', 'haifa-lgbt-history-project', 'Haifa', 'IL',
       null, 'Archive of LGBT history in Haifa, founded 2015.', '%haifa lgbt history%'),
      ('Museum of Transfeminine Art', 'museum-of-transfeminine-art', 'Mexico City', 'MX',
       null, 'Museum of art by trans women in Mexico City.', '%transfeminine art%'),
      ('Transmasculine Memory Archive', 'transmasculine-memory-archive', 'Mexico City', 'MX',
       null, 'Archive of transmasculine history in Mexico, founded 2023.', '%transmasculine memory%'),
      ('Claudia Pía Baudracco Library', 'claudia-pia-baudracco-library', 'Quilmes', 'AR',
       null, 'Library and archive in memory of trans activist Claudia Pía Baudracco, founded 2018.', '%baudracco%'),
      ('Dissident Archive', 'dissident-archive-bahia-blanca', 'Bahía Blanca', 'AR',
       null, 'Archive of LGBT history in Bahía Blanca.', '%dissident archive%'),
      ('Mapping Mostri Dissident', 'mapping-mostri-dissident', 'Mar del Plata', 'AR',
       null, 'Map of LGBT events and places in Mar del Plata, started 2024.', '%mostri dissident%'),
      ('LUQS', 'luqs-frankfurt', 'Frankfurt am Main', 'DE',
       'https://luqs-frankfurt.de', 'Lesbian and gay library and archive in Frankfurt am Main, founded 1991.', 'luqs%'),
      ('Fonds Suzan Daniel', 'fonds-suzan-daniel', 'Ghent', 'BE',
       'http://www.fondssuzandaniel.be', 'Belgian LGBTQIA+ archive, founded 1996.', '%suzan daniel%'),
      ('Pittsburgh Queer History Project', 'pittsburgh-queer-history-project', 'Pittsburgh', 'US',
       'https://pittsburghqueerhistory.com', 'Digital archive of LGBTQ+ history in Pittsburgh, started 2012.', '%pittsburgh queer history%'),
      ('Trans Music Archive', 'trans-music-archive', 'New York', 'US',
       'https://www.transmusicarchive.org/', 'Nonprofit archive of music by trans artists, founded 2025.', '%trans music archive%'),
      ('Korea Queer Archive', 'korea-queer-archive', 'Seoul', 'KR',
       'https://queerarchive.org', 'Archive of queer history in South Korea.', '%korea queer archive%'),
      ('QAMRA', 'qamra-bengaluru', 'Bengaluru', 'IN',
       'https://qamra.in/', 'Queer archive in India, founded 2017.', 'qamra%'),
      ('The Swedish Archive for Queer Moving Images', 'swedish-archive-for-queer-moving-images', null, 'SE',
       'https://saqmi.se/', 'Platform and archive for queer moving images in Sweden.', '%queer moving images%'),
      ('KvirArhiv', 'kvirarhiv', null, 'BA',
       'http://www.kvirarhiv.org', 'Initiative building an archive of LGBTIQA history in Bosnia and Herzegovina and the region.', '%kvirarhiv%'),
      ('Lithuanian Queer Archive', 'lithuanian-queer-archive', null, 'LT',
       null, 'LGBT archiving project in Lithuania, started 2020.', '%lithuanian queer archive%'),
      ('Archivo y Museo Nacional Cuir', 'archivo-y-museo-nacional-cuir', null, 'CL',
       null, 'Digital archive of LGBTQ+ history in Chile.', '%museo nacional cuir%'),
      ('Archivo histórico del movimiento feminista de lesbianas en México – Yan María Yaoyólotl', 'archivo-lesbico-yan-maria-yaoyolotl', null, 'MX',
       'https://archivolesbico.yanmaria.org/', 'Historical archive of the lesbian feminist movement in Mexico.', '%yan mar%'),
      ('Colombia Trans Cuir No Binaria', 'colombia-trans-cuir-no-binaria', null, 'CO',
       null, 'Archive of trans, queer and nonbinary history in Colombia.', '%colombia trans cuir%'),
      ('Angolan Identity Archive', 'angolan-identity-archive', null, 'AO',
       null, 'LGBTQ+ archive in Angola, founded 2017.', '%angolan identity archive%'),
      ('Taiwan LGBTQ+ Digital Museum', 'taiwan-lgbtq-digital-museum', null, 'TW',
       'https://plaza.openmuseum.tw/taiwanlgbtqmuseum', 'Digital repository of LGBTQ+ history in Taiwan, launched 2025.', '%taiwan lgbtq%'),
      ('Qi''Wa Archive', 'qiwa-archive', null, 'BO',
       null, 'LGBTQ+ archive in Bolivia.', '%qi''wa%')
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

  -- 3. Duplicates. The GALA duplicate is filed under India, and merges across
  -- countries are refused, so it first gets the Johannesburg row's location.
  update public.venues d
     set city_id = k.city_id, country_id = k.country_id, city = k.city, country = k.country
    from public.venues k
   where d.id = '3958a5ca-036d-476c-be36-3b47b4e4fe55' and k.id = '56d6ba70-50fe-4e59-bfff-08f091c62fbb'
     and d.duplicate_of_id is null and k.duplicate_of_id is null
     and d.website ~* 'gala\.co\.za' and d.country_id is distinct from k.country_id;
  if exists (select 1 from public.venues where id = '56d6ba70-50fe-4e59-bfff-08f091c62fbb' and duplicate_of_id is null)
     and exists (select 1 from public.venues where id = '3958a5ca-036d-476c-be36-3b47b4e4fe55' and duplicate_of_id is null) then
    perform public.merge_venues('56d6ba70-50fe-4e59-bfff-08f091c62fbb', '3958a5ca-036d-476c-be36-3b47b4e4fe55');
  end if;
  if exists (select 1 from public.venues where id = '2b227520-e7b3-456f-ad82-8340b73681b8' and duplicate_of_id is null)
     and exists (select 1 from public.venues where id = 'b558b754-cacc-450f-b80f-478d990ee306' and duplicate_of_id is null) then
    perform public.merge_venues('2b227520-e7b3-456f-ad82-8340b73681b8', 'b558b754-cacc-450f-b80f-478d990ee306');
  end if;
  update public.venues set category = 'other'
   where id = '2b227520-e7b3-456f-ad82-8340b73681b8' and category = 'outdoor';
end
$mig$;

do $verify$
begin
  if exists (select 1 from public.venues
              where id in ('3958a5ca-036d-476c-be36-3b47b4e4fe55', 'b558b754-cacc-450f-b80f-478d990ee306')
                and duplicate_of_id is null)
     and exists (select 1 from public.venues
                  where id in ('56d6ba70-50fe-4e59-bfff-08f091c62fbb', '2b227520-e7b3-456f-ad82-8340b73681b8')
                    and duplicate_of_id is null) then
    raise exception 'GALA/Bishopsgate duplicates still live after merge';
  end if;
  if exists (select 1 from public.venues where id = '2b227520-e7b3-456f-ad82-8340b73681b8' and category = 'outdoor') then
    raise exception 'Bishopsgate LGBTQIA+ Archives still filed as outdoor';
  end if;
end
$verify$;
