-- Duplicate LGBTQ archive rows found while checking the Wikipedia museum/archive
-- categories (see 99991798811151). Merges are reversible (merge audit +
-- unmerge_venues / unmerge_entities).
--
-- Gerber/Hart Library & Archives (Chicago): keep bbed9bf2 (6500 N Clark St,
--   website, phone). Drop 251f4aa5 (1127 W Granville Ave, the pre-2017 address).
-- Háttér Society (Budapest): keep 5ac0f0ef (website, phone, slug hatter-society);
--   its empty address and coordinates are filled from cdf57531 (Nádor u. 11),
--   which is then merged in.
-- Lesbian Herstory Archives (Brooklyn): keep 17e0144a (website, phone, linked
--   organization). Its address was only "Brooklyn, New York" and its
--   coordinates point into Flatbush; both are taken from 2ca2f6f8
--   (484 14th Street, Park Slope), which is then merged in.
-- Leather Archives & Museum organizations: keep 9f0bbc75 (linked to the venue,
--   website). Drop 1ea1753c ("Leather Archives Museum", no venue, no website).
--
-- Every step is guarded on both rows still being live, so a re-run or an
-- earlier manual merge changes nothing.

do $mig$
declare
  v_gh_keep  constant uuid := 'bbed9bf2-4f3f-4554-b1a4-efcc389cfa5d';
  v_gh_drop  constant uuid := '251f4aa5-908e-4310-92ba-4e52bd3d0967';
  v_ht_keep  constant uuid := '5ac0f0ef-b215-4469-ba0a-dd8564827998';
  v_ht_drop  constant uuid := 'cdf57531-aeec-4acd-96a5-c63ce2ab3f57';
  v_lha_keep constant uuid := '17e0144a-f6e7-4163-a380-9d9b11c06a42';
  v_lha_drop constant uuid := '2ca2f6f8-aba5-41e7-a36c-0f67d186df5f';
  v_la_keep  constant uuid := '9f0bbc75-9dde-41b0-8aef-743e6e2095c7';
  v_la_drop  constant uuid := '1ea1753c-3016-4369-8df4-32d8128951c7';
  pair record;
begin
  perform set_config('app.actor', 'migration:99991798811648_lgbtq_archives_duplicate_merges', true);

  -- Fill the kept rows from the rows being merged in.
  update public.venues k
     set address   = d.address,
         latitude  = d.latitude,
         longitude = d.longitude
    from public.venues d
   where k.id = v_ht_keep and d.id = v_ht_drop
     and k.duplicate_of_id is null and d.duplicate_of_id is null
     and nullif(btrim(k.address), '') is null and k.latitude is null
     and d.latitude is not null;

  update public.venues k
     set address     = '484 14th Street, Park Slope, Brooklyn',
         postal_code = coalesce(nullif(btrim(k.postal_code), ''), '11215'),
         latitude    = d.latitude,
         longitude   = d.longitude
    from public.venues d
   where k.id = v_lha_keep and d.id = v_lha_drop
     and k.duplicate_of_id is null and d.duplicate_of_id is null
     and k.address = 'Brooklyn, New York';

  for pair in
    select * from (values (v_gh_keep, v_gh_drop), (v_ht_keep, v_ht_drop), (v_lha_keep, v_lha_drop)) t(keep_id, drop_id)
  loop
    if exists (select 1 from public.venues where id = pair.keep_id and duplicate_of_id is null)
       and exists (select 1 from public.venues where id = pair.drop_id and duplicate_of_id is null) then
      perform public.merge_venues(pair.keep_id, pair.drop_id);
    else
      raise notice 'venue pair % <- %: not both live, skipped', pair.keep_id, pair.drop_id;
    end if;
  end loop;

  if exists (select 1 from public.organizations where id = v_la_keep and duplicate_of_id is null)
     and exists (select 1 from public.organizations where id = v_la_drop and duplicate_of_id is null) then
    perform public.merge_entities(p_type => 'organization', p_keep_id => v_la_keep, p_drop_id => v_la_drop);
  else
    raise notice 'Leather Archives organizations: not both live, skipped';
  end if;
end
$mig$;

do $verify$
begin
  if exists (select 1 from public.venues
              where id in ('251f4aa5-908e-4310-92ba-4e52bd3d0967', 'cdf57531-aeec-4acd-96a5-c63ce2ab3f57',
                           '2ca2f6f8-aba5-41e7-a36c-0f67d186df5f')
                and duplicate_of_id is null)
     and exists (select 1 from public.venues
                  where id in ('bbed9bf2-4f3f-4554-b1a4-efcc389cfa5d', '5ac0f0ef-b215-4469-ba0a-dd8564827998',
                               '17e0144a-f6e7-4163-a380-9d9b11c06a42')
                    and duplicate_of_id is null) then
    raise exception 'archive venue duplicates still live after merge';
  end if;
end
$verify$;
