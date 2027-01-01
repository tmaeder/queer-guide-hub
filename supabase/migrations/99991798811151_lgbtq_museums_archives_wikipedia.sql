-- LGBTQ museums and archives from Wikipedia, checked 2027-01-01 against
--   Category:LGBTQ_museums_and_archives (+ _in_the_United_States, _in_Canada,
--   _in_California): 51 distinct articles.
--
-- Already present (22): Schwules Museum, Queer Britain, Leslie-Lohman, Leather
--   Archives & Museum, Lesbian Herstory Archives, Gerber/Hart, The ArQuives,
--   Stonewall National Museum, June L. Mazer, ONE Archives (USC), GLBT Historical
--   Society / GLBT History Museum, Centrum Schwule Geschichte, Forum Queeres
--   Archiv München, Australian Queer Archives, IHLIA, Hall-Carpenter (Bishopsgate),
--   Háttér Society (the Háttér Archive is part of it), Institut für
--   Sexualwissenschaft (site), Qtopia Sydney, Museu da Diversidade Sexual,
--   The History Project (Queer History Boston), Pauli Murray Center (Family Home),
--   The OUTWORDS Archive.
--
-- Added as venues (8): places a visitor can go. Addresses from the
--   organisation's own site (Charlotte Museum, Lambda Archives, AGQ, National
--   Library of Ireland, Indianapolis Public Library) or Wikidata P6375 (Tretter,
--   UVic). Collections housed in a host library are filed at the host address.
--
-- Added as organizations (16): no public visitor address. Online archives
--   (Digital Transgender Archive, QZAP), museums in development (American
--   LGBTQ+ Museum, opening 2028; National LGBT Museum), halls of fame, archives
--   held by another institution (OQHC at Oregon Historical Society, BC Gay and
--   Lesbian Archives at City of Vancouver Archives), Gulf Coast Archive and
--   Museum (museum space closed, archive by appointment), and two places at
--   private homes: Faerie Playhouse (its site: "a private residence and not open
--   to the public") and Sexual Minorities Archives. No address is stored for
--   either.
--
-- Skipped: Queermuseu (a 2017 exhibition), Transgender Oral History Project
--   (defunct media project), "Queer community archives" (concept article).
--
-- Also: four museums/archives were filed as category 'outdoor' by their source
--   imports; they are refiled, guarded on the current value.

do $mig$
declare
  r   record;
  v_city uuid;
  v_country uuid;
begin
  perform set_config('app.actor', 'migration:99991798811151_lgbtq_museums_archives_wikipedia', true);

  -- 1. Venues
  for r in
    select * from (values
      ('Charlotte Museum Te Whare Takatāpui-Wāhine o Aotearoa', 'charlotte-museum-auckland', 'gallery',
       '1A Howe Street, Freemans Bay', null::text, 'Auckland', 'NZ', 'Auckland',
       -36.85812::double precision, 174.75515::double precision, 'https://www.charlottemuseum.co.nz/', null::text, null::text,
       'Museum of lesbian history and culture, off Karangahape Road. Collections, exhibitions and a community space.',
       '%charlotte museum%'),
      ('Lambda Archives of San Diego', 'lambda-archives-of-san-diego', 'other',
       '4545 Park Blvd, Suite 104', '92116', 'San Diego', 'US', 'California',
       null, null, 'https://www.lambdaarchives.org/', '+16192601522', 'info@lambdaarchives.org',
       'Community archive of LGBTQ history in San Diego, Northern Baja California and Imperial County. '
    || 'Photographs, manuscripts, ephemera and textiles; open for research visits.',
       '%lambda archives%'),
      ('Archives gaies du Québec', 'archives-gaies-du-quebec', 'other',
       '1000 rue Atateken, local 201A', 'H2L 3K5', 'Montreal', 'CA', 'Quebec',
       45.5155886, -73.555386, 'https://agq.qc.ca/', null, null,
       'Quebec Gay Archives. Community archive of LGBTQ2S+ history in Quebec, founded 1983: periodicals, '
    || 'books, audiovisual material, posters and art.',
       '%archives gaies%'),
      ('Transgender Archives at the University of Victoria', 'transgender-archives-university-of-victoria', 'other',
       'Mearns Centre for Learning, 3800 Finnerty Road', null, 'Victoria', 'CA', 'British Columbia',
       null, null, 'https://transgenderarchives.uvic.ca/', null, null,
       'Largest transgender archive in the world, held in the University of Victoria Libraries Special Collections. '
    || 'Open to the public free of charge for research.',
       '%transgender archives%'),
      ('Jean-Nickolaus Tretter Collection', 'tretter-collection-minneapolis', 'other',
       'Elmer L. Andersen Library, 222 21st Avenue South, Suite 111', '55455', 'Minneapolis', 'US', 'Minnesota',
       44.973147, -93.243047, 'https://www.lib.umn.edu/tretter', null, null,
       'LGBTQ history collection of the University of Minnesota Libraries, over 40,000 items; '
    || 'largest LGBTQ archive in the Upper Midwest.',
       '%tretter%'),
      ('Chris Gonzalez Collection', 'chris-gonzalez-collection-indianapolis', 'other',
       'Central Library, 40 East Saint Clair Street', '46204', 'Indianapolis', 'US', 'Indiana',
       null, null, null, null, null,
       'LGBTQ+ special collection of more than 7,000 items at the Indianapolis Public Library Central Library, '
    || 'named for Indiana Youth Group founder Chris Gonzalez. Open to the public since 2019.',
       '%gonzalez collection%'),
      ('Irish Queer Archive', 'irish-queer-archive', 'other',
       'National Library of Ireland, 7/8 Kildare Street', 'D02 P638', 'Dublin', 'IE', 'Leinster',
       53.34111, -6.25444, null, null, null,
       'Ireland''s largest collection on LGBT history: press cuttings from the late 1960s, Irish lesbian and gay '
    || 'periodicals since 1974, organisational records and ephemera. Held at the National Library of Ireland.',
       '%irish queer archive%'),
      ('Cork LGBT+ Archive', 'cork-lgbt-archive', 'other',
       'Cork Public Museum, Fitzgerald''s Park', null, 'Cork', 'IE', 'Munster',
       null, null, null, null, null,
       'Community archive of LGBT history in Cork, founded 2013 by Orla Egan. Physical collections at Cork Public '
    || 'Museum; digital copies in the Digital Repository of Ireland.',
       '%cork lgbt%')
    ) t(name, slug, category, address, postal_code, city, cc, region, lat, lng, website, phone, email, description, pat)
  loop
    select c.id, c.country_id into v_city, v_country
      from public.cities c join public.countries co on co.id = c.country_id
     where c.duplicate_of_id is null and co.code = r.cc and lower(c.name) = lower(r.city)
       and (c.region_name is null or c.region_name = r.region)
     order by (c.region_name = r.region) desc nulls last
     limit 1;
    if v_city is null then
      raise notice 'venue %: city % (%) absent, skipped', r.name, r.city, r.cc;
      continue;
    end if;
    if exists (select 1 from public.venues
                where duplicate_of_id is null
                  and (slug = r.slug or lower(name) like r.pat)) then
      raise notice 'venue %: already present, skipped', r.name;
      continue;
    end if;
    begin
      insert into public.venues (name, slug, category, address, postal_code, city, city_id, country, country_id,
                                 latitude, longitude, website, phone, email, description, tags, data_source)
      values (r.name, r.slug, r.category, r.address, r.postal_code, r.city, v_city, r.cc, v_country,
              r.lat, r.lng, r.website, r.phone, r.email, r.description, array['queer-friendly'], 'manual');
    exception when unique_violation then
      raise notice 'venue %: matching content already exists, skipped (%)', r.name, sqlerrm;
    end;
  end loop;

  -- 2. Organizations (no visitor address)
  for r in
    select * from (values
      ('Sexual Minorities Archives', 'sexual-minorities-archives', 'Holyoke', 'US', 'Massachusetts',
       'https://sexualminoritiesarchives.wordpress.com/',
       'One of the oldest LGBTQI archives in the US, founded in Chicago in 1974; holds the Leslie Feinberg Library. '
    || 'Housed in a private home; visits by arrangement.', '%sexual minorities archive%'),
      ('Gulf Coast Archive and Museum', 'gulf-coast-archive-and-museum', 'Houston', 'US', 'Texas',
       'http://gcam.org/',
       'Archive of LGBT history of the Texas Gulf Coast, founded 1999. The museum space has closed; '
    || 'the archive is available by appointment.', '%gulf coast archive%'),
      ('Faerie Playhouse', 'faerie-playhouse', 'New Orleans', 'US', 'Louisiana',
       'https://www.faerieplayhouse.org/',
       'LGBTQ history project in the former Tremé home of activists Stewart Butler and Alfred Doolittle, '
    || 'with a memorial garden. The house is a private residence and not open to the public.', '%faerie playhouse%'),
      ('LGBTQ History Museum of Central Florida', 'lgbtq-history-museum-of-central-florida', 'Orlando', 'US', 'Florida',
       'http://www.floridalgbtqmuseum.org/',
       'Collects and exhibits LGBTQ history of ten Central Florida counties, with the RICHES program at the '
    || 'University of Central Florida.', '%history museum of central florida%'),
      ('Oregon Queer History Collective', 'oregon-queer-history-collective', 'Portland', 'US', 'Oregon',
       'https://www.glapn.org',
       'Formerly the Gay and Lesbian Archives of the Pacific Northwest, founded 1994. Its archives are held at the '
    || 'Oregon Historical Society.', '%oregon queer history%'),
      ('BC Gay and Lesbian Archives', 'bc-gay-and-lesbian-archives', 'Vancouver', 'CA', 'British Columbia',
       null,
       'Archive of British Columbia queer history founded in 1976 by Ron Dutton; donated in 2018 to the '
    || 'City of Vancouver Archives.', '%bc gay and lesbian%'),
      ('Tucson Gay Museum', 'tucson-gay-museum', 'Tucson', 'US', 'Arizona',
       'http://www.tucsongaymuseum.org/',
       'Virtual museum and collection of archival material on LGBT history in Tucson and Phoenix. '
    || 'Member of the Arizona LGBTQIA+ Archives.', '%tucson gay museum%'),
      ('Archivo de la Memoria Trans', 'archivo-de-la-memoria-trans', 'Buenos Aires', 'AR', 'Autonomous City of Buenos Aires',
       'https://archivotrans.ar/',
       'Argentine community archive of trans, transsexual and travesti history, founded 2012 by María Belén Correa.',
       '%memoria trans%'),
      ('Digital Transgender Archive', 'digital-transgender-archive', 'Worcester', 'US', 'Massachusetts',
       'https://www.digitaltransgenderarchive.net/',
       'Online repository of digitised transgender history material from archives worldwide.',
       '%digital transgender%'),
      ('Queer Zine Archive Project', 'queer-zine-archive-project', 'Milwaukee', 'US', 'Wisconsin',
       'https://www.qzap.org/',
       'Online archive of queer zines, founded 2003.', '%zine archive%'),
      ('American LGBTQ+ Museum', 'american-lgbtq-museum', 'New York', 'US', 'New York',
       null,
       'LGBTQ history museum in development on the Upper West Side, on the top floor of the New-York Historical '
    || 'Society. Opening planned for 2028.', '%american lgbtq%museum%'),
      ('National LGBT Museum', 'national-lgbt-museum', null, 'US', null,
       'https://nationallgbtmuseum.org/',
       'Proposed national LGBT museum in the United States.', '%national lgbt%museum%'),
      ('LGBTQ Sports Hall of Fame', 'lgbtq-sports-hall-of-fame', 'Chicago', 'US', 'Illinois',
       'https://www.sportsequalityfoundation.org/',
       'Hall of fame for LGBTQ and allied people in sport, established 2013.', '%sports hall of fame%'),
      ('Q Hall of Fame Canada', 'q-hall-of-fame-canada', 'Vancouver', 'CA', 'British Columbia',
       'http://www.qhalloffame.ca/',
       'Canadian hall of fame for people and organisations in LGBTQ history, established 2009.', '%q hall of fame%'),
      ('Pride Library', 'pride-library-western-university', 'London', 'CA', 'Ontario',
       null,
       'LGBTQ library collection of Western University Libraries.', '%pride library%'),
      ('Transgender Archive (Houston)', 'transgender-archive-houston', 'Houston', 'US', 'Texas',
       null,
       'Collection of transgender history started by Cristan Williams and donated to the Transgender Foundation '
    || 'of America in 2008.', '%transgender archive%houston%')
    ) t(name, slug, city, cc, region, website, description, pat)
  loop
    v_city := null;
    select co.id into v_country from public.countries co where co.code = r.cc;
    if r.city is not null then
      select c.id into v_city
        from public.cities c
       where c.duplicate_of_id is null and c.country_id = v_country and lower(c.name) = lower(r.city)
         and (c.region_name is null or c.region_name = r.region)
       order by (c.region_name = r.region) desc nulls last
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

  -- 3. Museums and archives filed as 'outdoor'
  update public.venues set category = 'gallery'
   where id in ('1bd4f2e3-b769-46db-96be-1b784f596d4f',   -- Stonewall National Museum & Archives
                '49bd4812-b91b-42bf-92da-57a5822b9fc6')   -- Museu da Diversidade Sexual
     and category = 'outdoor';
  update public.venues set category = 'other'
   where id in ('72e632a0-65de-4b15-97fb-b749799b2466',   -- The ArQuives
                'd8563ed2-dab0-4c43-951d-ba745dc338f2')   -- June L. Mazer Lesbian Archives
     and category = 'outdoor';
end
$mig$;

do $verify$
declare v_missing text;
begin
  select string_agg(p, ', ') into v_missing
    from unnest(array['%charlotte museum%', '%lambda archives%', '%archives gaies%', '%transgender archives%',
                      '%tretter%', '%gonzalez collection%', '%irish queer archive%', '%cork lgbt%']) p
   where not exists (select 1 from public.venues v where v.duplicate_of_id is null and lower(v.name) like p);
  if v_missing is not null then
    raise notice 'venues not present after migration (city row absent?): %', v_missing;
  end if;
  if exists (select 1 from public.venues
              where id in ('1bd4f2e3-b769-46db-96be-1b784f596d4f', '49bd4812-b91b-42bf-92da-57a5822b9fc6',
                           '72e632a0-65de-4b15-97fb-b749799b2466', 'd8563ed2-dab0-4c43-951d-ba745dc338f2')
                and category = 'outdoor') then
    raise exception 'museum/archive venues still filed as outdoor';
  end if;
  if exists (select 1 from public.organizations
              where slug in ('faerie-playhouse', 'sexual-minorities-archives') and address is not null) then
    raise exception 'private-residence archive carries an address';
  end if;
end
$verify$;
