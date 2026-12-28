-- Four venues shown in the wrong city; two of them were also duplicates.
--
-- Found while correcting postcodes (99991798390438), read again 2026-12-28.
--
-- 1. "HAZ – Queer Zürich" (haz-queer-zuerich-1), Zollstrasse 117, filed under
--    Winterthur: the same place as Regenbogenhaus, Zürich, into which two other
--    HAZ rows are already merged. Merged there. haz-queer-zuerich-2 stays as it
--    is: archived as an office (99991797442286) and tied to the HAZ
--    organisation, which is a separate profile and is not touched.
-- 2. "wilsch - Winterthurer Lesben und Schwule", Badgasse 8, filed under
--    St. Gallen: the same place as wilsch, Winterthur. Merged there. The
--    survivor's postcode 8403 becomes 8400 (association listing on guidle.com:
--    Badgasse 8, 8400 Winterthur).
-- 3. Kysthotellet, Kystvej 26, Grenaa, filed under Roskilde, 4000. Grenaa had no
--    city row; it gets one (coordinates: en.wikipedia.org/wiki/Grenaa, no
--    Wikidata id guessed). Postcode 8500 per the hotel's directory listings.
-- 4. Foley Square is linked to New York, but its city text named a barangay in
--    Quezon City. Only the text changes.
--
-- Merges are reversible with unmerge_venues. Every step requires the value that
-- was read, so a correction made in the meantime stands.

do $fix$
declare
  p record;
  v_dk uuid;
  v_city uuid;
begin
  set local lock_timeout = '15s';
  perform set_config('app.actor', 'migration:99991798483614_venue_wrong_city_links_and_duplicates', true);

  for p in
    select * from (values
      ('22b61a52-29a4-4faa-9bcf-da70b3f222c3'::uuid, '2bb192ed-3aec-4a4a-81ca-3111745bf69a'::uuid, 'Zollstrasse 117'),
      ('1bb57aca-56a3-49d9-aee5-f19aacf7b6bb'::uuid, '05d7fbd9-a46c-4c18-925c-9c53692d7b47'::uuid, 'Badgasse 8')
    ) t(keep_id, drop_id, street)
  loop
    if exists (select 1 from public.venues k, public.venues d
                where k.id = p.keep_id and d.id = p.drop_id
                  and k.duplicate_of_id is null and d.duplicate_of_id is null
                  and k.closed_at is null and k.review_status is distinct from 'archived'
                  and position(p.street in k.address) > 0 and position(p.street in d.address) > 0) then
      perform public._venue_merge_core(p.keep_id, p.drop_id, null);
    else
      raise notice 'skip merge %<-%: a row moved or is already merged', p.keep_id, p.drop_id;
    end if;
  end loop;

  update public.venues set postal_code = '8400'
   where id = '1bb57aca-56a3-49d9-aee5-f19aacf7b6bb' and postal_code = '8403' and address = 'Badgasse 8';

  if exists (select 1 from public.venues
              where id = '725973e6-711f-41ec-b19a-b2b3f29994ff' and duplicate_of_id is null
                and city_id = 'c9bd0247-5b88-4ea2-ba06-57bc888315fd' and address ilike '%Grenaa%') then
    select country_id into v_dk from public.cities where id = 'c9bd0247-5b88-4ea2-ba06-57bc888315fd';
    select id into v_city from public.cities
     where country_id = v_dk and lower(name) in ('grenaa', 'grenå') and duplicate_of_id is null
     order by created_at limit 1;
    if v_city is null then
      insert into public.cities (name, slug, country_id, region_name, timezone, latitude, longitude,
                                 data_source, needs_attention, field_provenance)
      values ('Grenaa', 'grenaa', v_dk, 'Central Denmark Region', 'Europe/Copenhagen', 56.41608, 10.89226,
              'migration:grenaa_city', true,
              jsonb_build_object('city_resolve', jsonb_build_object(
                'action', 'created', 'source', 'migration:99991798483614_venue_wrong_city_links_and_duplicates',
                'reason', 'Kysthotellet in Grenaa had no city row to link to', 'at', now())))
      returning id into v_city;
    end if;
    update public.venues
       set city_id = v_city, city = 'Grenaa', state = 'Central Denmark Region', postal_code = '8500'
     where id = '725973e6-711f-41ec-b19a-b2b3f29994ff';
  end if;

  update public.venues set city = 'New York'
   where id = '5c4b789c-d348-44df-84e5-edfee7a9a739'
     and city_id = '2a13fd8c-175c-4a34-bacc-7bb5afaa4506' and city ilike 'barangay%';
end
$fix$;

do $verify$
begin
  if exists (select 1 from public.venues v
              where v.duplicate_of_id is null
                and ((v.id = '2bb192ed-3aec-4a4a-81ca-3111745bf69a' and v.city_id = '05599810-ae82-4f75-95e5-8f31f1ecc6fe')
                  or (v.id = '05d7fbd9-a46c-4c18-925c-9c53692d7b47' and v.city_id = '0ddd4de6-4c53-4f44-9e65-7676e7d70b9d')
                  or (v.id = '725973e6-711f-41ec-b19a-b2b3f29994ff' and v.city_id = 'c9bd0247-5b88-4ea2-ba06-57bc888315fd')
                  or (v.id = '5c4b789c-d348-44df-84e5-edfee7a9a739' and v.city ilike 'barangay%'))) then
    raise exception 'a venue is still shown in the wrong city';
  end if;
end
$verify$;
