-- Fourth pass on LGBTQ archives: curated directories, checked 2027-01-02.
--   University of Wisconsin GWS librarian lists (United States, International),
--   International LGBTQ+ Heritage Month "Queer history archives",
--   The ArQuives "Other 2SLGBTQIA+ Collections in Canada",
--   Australian Queer Archives "LGBTIQ+ Archives".
--
-- Added as organizations (18): archives, libraries and museums not yet listed.
--   No addresses: none was confirmed on the institution's own site, several
--   are online-only or hosted by another institution.
-- Not added: collections inside places already listed (John J. Wilcox Jr.
--   Archives at the William Way Center, Earl Greely Library at OutReach
--   Madison, Lesbian and Gay Newsmedia Archive at Bishopsgate, the Schomburg
--   Black Gay and Lesbian Archive), single university collections and
--   oral-history projects, London Metropolitan Archives (general archive),
--   Center for Sex & Culture (its domain no longer resolves).
--
-- Duplicate merged (reversible): "Lesbian and Gay Archives of New Zealand"
--   (1a710111, added in 99991798830552) into "Kawe Mahara Queer Archives
--   Aotearoa" (cc399121), its current name. The kept row takes the website and
--   city first.

do $mig$
declare
  r record;
  v_city uuid;
  v_country uuid;
  v_keep constant uuid := 'cc399121-e71e-411c-a8c8-dbcb3ebb3471';
  v_drop constant uuid := '1a710111-33b4-4842-974e-91505c1f3941';
begin
  perform set_config('app.actor', 'migration:99991798884555_lgbtq_archives_directories', true);

  for r in
    select * from (values
      ('Hunter Rainbow History Group', 'hunter-rainbow-history-group', 'Newcastle', 'AU', 'New South Wales', null::text,
       'Community history group documenting LGBTIQ+ history in Newcastle and the Hunter region.', '%hunter rainbow%'),
      ('Victorian Women''s Liberation and Lesbian Feminist Archives', 'victorian-womens-liberation-lesbian-feminist-archives', 'Melbourne', 'AU', 'Victoria', null,
       'Archive of the women''s liberation and lesbian feminist movements in Victoria.', '%lesbian feminist archive%'),
      ('WestPride Archives', 'westpride-archives', 'Perth', 'AU', 'Western Australia', null,
       'LGBTIQ+ archive of Western Australia, formerly the Gay and Lesbian Archives WA (GALAWA).', '%westpride%'),
      ('Pride NZ', 'pride-nz', null, 'NZ', null, null,
       'Online archive of LGBTIQ+ oral histories and events in New Zealand.', 'pride nz%'),
      ('Queer Indonesia Archive', 'queer-indonesia-archive', null, 'ID', null, null,
       'Archive of queer history and culture in Indonesia.', '%queer indonesia%'),
      ('Louise Lawrence Transgender Archive', 'louise-lawrence-transgender-archive', 'Vallejo', 'US', 'California', null,
       'Archive of transgender history, named after trans pioneer Louise Lawrence.', '%louise lawrence%'),
      ('ONE Archives Foundation', 'one-archives-foundation', 'Los Angeles', 'US', 'California', null,
       'Foundation that runs exhibitions and education programmes based on the ONE Archives at the USC Libraries.', '%one archives foundation%'),
      ('Archivos y Memorias Diversas', 'archivos-y-memorias-diversas', 'Mexico City', 'MX', null, null,
       'Archive of LGBTIQ+ history in Mexico.', '%memorias diversas%'),
      ('Archivo Cubanecuir', 'archivo-cubanecuir', null, 'CU', null, null,
       'Archive of queer history in Cuba.', '%cubanecuir%'),
      ('QRAB – Queerrörelsens Arkiv och Bibliotek', 'qrab-gothenburg', 'Gothenburg', 'SE', null, null,
       'Archive and library of the queer movement in Sweden.', '%qrab%'),
      ('The Unstraight Museum', 'unstraight-museum', 'Stockholm', 'SE', null, 'https://www.unstraight.org/',
       'Museum of queer life stories and objects, with exhibitions in Stockholm and online.', '%unstraight%'),
      ('Fundacja Q', 'fundacja-q', 'Warsaw', 'PL', null, null,
       'Foundation preserving queer history and culture in Poland.', 'fundacja q%'),
      ('Newfoundland and Labrador''s Digital Queer Archive', 'nl-digital-queer-archive', 'St. John''s', 'CA', 'Newfoundland and Labrador', null,
       'Digital archive of queer history in Newfoundland and Labrador.', '%digital queer archive%'),
      ('La Mandragore: Bibliothèque féministe queer', 'la-mandragore-montreal', 'Montreal', 'CA', 'Quebec', null,
       'Queer feminist community library in Montreal.', '%mandragore%'),
      ('Dick''s Lending Library', 'dicks-lending-library-montreal', 'Montreal', 'CA', 'Quebec', null,
       'Queer community lending library in Montreal.', '%dick''s lending%'),
      ('Arizona Queer Archives', 'arizona-queer-archives', 'Tucson', 'US', 'Arizona', 'http://azqueerarchives.org/',
       'Community archive of LGBTQ history in Arizona.', '%arizona queer archive%'),
      ('Wisconsin LGBT History Project', 'wisconsin-lgbt-history-project', 'Milwaukee', 'US', 'Wisconsin', 'http://www.mkelgbthist.org/',
       'Documents LGBTQ history in Milwaukee and Wisconsin through an online archive, exhibits and tours.', '%wisconsin lgbt history%'),
      ('Muzeul Queer', 'muzeul-queer', null, 'RO', null, 'https://muzeulqueer.com/',
       'Online museum of LGBTI history and activism in Romania.', '%muzeul queer%')
    ) t(name, slug, city, cc, region, website, description, pat)
  loop
    v_city := null;
    select co.id into v_country from public.countries co where co.code = r.cc;
    if r.city is not null then
      select c.id into v_city from public.cities c
       where c.duplicate_of_id is null and c.country_id = v_country and lower(c.name) = lower(r.city)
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

  -- LAGANZ -> Kawe Mahara
  if exists (select 1 from public.organizations where id = v_keep and duplicate_of_id is null)
     and exists (select 1 from public.organizations where id = v_drop and duplicate_of_id is null) then
    update public.organizations k
       set website    = coalesce(k.website, d.website),
           city_id    = coalesce(k.city_id, d.city_id),
           country_id = coalesce(k.country_id, d.country_id)
      from public.organizations d
     where k.id = v_keep and d.id = v_drop;
    perform public.merge_entities(p_type => 'organization', p_keep_id => v_keep, p_drop_id => v_drop);
  end if;
end
$mig$;
