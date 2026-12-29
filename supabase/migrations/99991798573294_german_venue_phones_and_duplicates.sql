-- German venue numbers stored as +49 490..., and the duplicate venues they kept
-- apart.
--
-- 1. 40 venues and 4 organisations get the correct number. Listed one by one: the
--    stored form alone does not prove the error, because 0490x area codes exist.
--    All listed places are in Berlin or Hamburg, far from the 0490x area; every
--    corrected number is a Berlin, Hamburg, Osnabrueck, mobile or service
--    number. Read from production 2026-12-29.
-- 2. 19 pairs are merged, each read by hand: same address or coordinates, same
--    number, same name. Reversible with unmerge_venues. Owner decisions: Hein &
--    Fiete is at Pulverteich 21; Lange Reihe 30-32 is Aidshilfe Hamburg;
--    Sonntags-Club and Peitschenhandel / gay-peitscht are one place each.
--    RoB / Frontplay stay separate: two brands that only share the number.
-- 3. Left out: Berghain (the two rows have different addresses) and Die Busche
--    (possibly closed).
--
-- A row whose name, number or merge state changed since then is skipped.

set local lock_timeout = '15s';

create temp table phone_fix on commit drop as
  select * from (values
    ('venues', '3c997460-cc23-4746-aba2-ced2dcfe6d96'::uuid, '+494903089627948', '+493089627948'),
    ('venues', 'f379d454-e506-4a05-862f-79e0bf204ebf', '+494903031486665', '+493031486665'),
    ('venues', '19bb570a-98f5-4ed0-bfcd-d3b634ba77f3', '+494903036468446', '+493036468446'),
    ('venues', 'ea5da49b-2a22-4400-98da-f9550e5841ec', '+49490302151414', '+49302151414'),
    ('venues', 'c5603cb4-84a8-4d40-afc6-88c860b5702d', '+494901806996633', '+491806996633'),
    ('venues', '33c06793-eec7-451e-99d6-fc058c05fc39', '+49490302424083', '+49302424083'),
    ('venues', 'b957a875-6f50-4f7c-96a9-839c06966278', '+49490302022007', '+49302022007'),
    ('venues', 'f34dfd8f-3986-4d60-b066-92e70fec4ab2', '+494903062705610', '+493062705610'),
    ('venues', '74bbe3b5-f791-46f2-9266-6b59a902c08d', '+494903021917220', '+493021917220'),
    ('venues', 'b9a7a4e5-cb5c-4b8b-ae7f-cc65880c29f9', '+494901712110489', '+491712110489'),
    ('venues', 'b6814e07-5d56-4344-bdd3-dbdda745b37b', '+494903067515494', '+493067515494'),
    ('venues', '2c129c92-8a81-4dbe-a0c3-e3525b713bb2', '+49490304553001', '+49304553001'),
    ('venues', 'f3ab67a1-d8cb-45da-9c48-47f1e608b769', '+494903023638818', '+493023638818'),
    ('venues', 'efe3b76f-193c-4568-9a84-8424c2ed8924', '+49490302181432', '+49302181432'),
    ('venues', '3bd3336a-2904-4f18-adf5-e56e5c28aa0f', '+49490302181432', '+49302181432'),
    ('venues', '78c998c2-51bc-407d-980b-c7b011ecaec7', '+494903050599919', '+493050599919'),
    ('venues', 'c4fba637-4d0e-4c2e-98e1-4f63943c386f', '+494903023631884', '+493023631884'),
    ('venues', '900c1da2-df51-4fa8-b21f-652edaf80028', '+494903025782573', '+493025782573'),
    ('venues', '9318b463-6004-4336-9230-696f02574f4a', '+494903039404840', '+493039404840'),
    ('venues', '1037a10e-0ea4-47d3-83b1-9468f5b19ea2', '+494903023635134', '+493023635134'),
    ('venues', '95390ba3-1eea-4514-b057-2e0c3418bbfe', '+494903021916300', '+493021916300'),
    ('venues', 'db5b615b-f015-4263-81fd-be822f02ba45', '+494903068080362', '+493068080362'),
    ('venues', '00098711-f059-4e1d-a17a-979da3ff8ba2', '+494905417607780', '+495417607780'),
    ('venues', 'ccdd0d2f-4acf-4dc9-87d5-af754ca0a12f', '+494903054737786', '+493054737786'),
    ('venues', '2ab32849-3ec4-4c45-9f20-fff5022f7863', '+494903021799951', '+493021799951'),
    ('venues', '6126729e-3c45-4ad5-8f70-3da44ebb577d', '+4949040240333', '+4940240333'),
    ('venues', '2d69855a-5db7-40cf-8f2e-c3135296c583', '+494903062607844', '+493062607844'),
    ('venues', '851e2f87-1eab-4bad-9d7e-ee2cb2e72bd4', '+494903031198345', '+493031198345'),
    ('venues', '016d6815-baf7-4449-ae3a-f48574c69255', '+494903040509713', '+493040509713'),
    ('venues', '57ae0852-4375-4152-9550-fbb1cebefd54', '+494903061659500', '+493061659500'),
    ('venues', 'd31516bb-c20e-468b-8b53-1771013eef06', '+494903023627444', '+493023627444'),
    ('venues', '7f971168-a187-40dd-91c9-ad8a8fdb22e0', '+494903021967400', '+493021967400'),
    ('venues', 'dbe42685-17de-43b4-ac91-ed990e517f78', '+494903062704270', '+493062704270'),
    ('venues', '9f64ea65-b417-4665-8b0a-4561a5fbb7b1', '+494903027581240', '+493027581240'),
    ('venues', '20b1e39d-4718-4a14-821a-aead2d6b7cd9', '+494901705872037', '+491705872037'),
    ('venues', 'f9b01762-d8c2-49e7-8b81-59a584ab5327', '+49490304497590', '+49304497590'),
    ('venues', 'f46326e3-f3a4-4143-b789-8d8a18a3523e', '+494903061652824', '+493061652824'),
    ('venues', '5d7acc92-0963-41f3-8d2a-0d898651afcf', '+494903023620354', '+493023620354'),
    ('venues', '08300e69-b41d-477b-9ce7-fc2c5d14185b', '+494901728121643', '+491728121643'),
    ('venues', '1c629f06-df7e-4e57-b4a5-672fdb14f4c6', '+494903021966604', '+493021966604'),
    ('organizations', '4ac0d59d-4680-43db-bd98-2cb96425913d', '+49490302181432', '+49302181432'),
    ('organizations', 'af358e48-5c92-42cd-8d51-cabf120ddb80', '+494903023631884', '+493023631884'),
    ('organizations', 'ed3b2ec7-ad94-43fb-ba50-dc0cda38cb1a', '+494903054737786', '+493054737786'),
    ('organizations', 'a4ff7eaf-487d-4163-8ff4-a65a65d899c2', '+494903023620354', '+493023620354')
  ) x(tbl, id, old_phone, new_phone);

do $fix$
declare
  p record;
  k public.venues%rowtype;
  d public.venues%rowtype;
  n int;
  v_merged int := 0;
begin
  perform set_config('app.actor', 'migration:german_venue_phones_and_duplicates', true);

  update public.venues v set phone = f.new_phone from phone_fix f
   where f.tbl = 'venues' and v.id = f.id and v.phone = f.old_phone and v.duplicate_of_id is null;
  get diagnostics n = row_count;
  raise notice 'venue phones corrected: %', n;
  update public.organizations o set phone = f.new_phone from phone_fix f
   where f.tbl = 'organizations' and o.id = f.id and o.phone = f.old_phone and o.duplicate_of_id is null;
  get diagnostics n = row_count;
  raise notice 'organisation phones corrected: %', n;

  for p in select * from (values
    ('49e8ed01-ab7a-4d6a-b01a-df6aff089b2c'::uuid, 'Cafe Kalwil', 'f3ab67a1-d8cb-45da-9c48-47f1e608b769'::uuid, 'Café Kalwil Berlin'),
    ('38c2c5fe-e097-4179-bfdf-70609c626ca1', 'Prinzknecht', 'd31516bb-c20e-468b-8b53-1771013eef06', 'Prinzknecht (MEN''S BAR)'),
    ('f4fd2581-35cd-44f3-9feb-6a3e48b85f25', 'Boxer Berlin', '74bbe3b5-f791-46f2-9266-6b59a902c08d', 'BOXER'),
    ('e044f531-54ad-46f3-bd80-3f14d0e75409', 'Der neue Oldtimer', '5d7acc92-0963-41f3-8d2a-0d898651afcf', 'The New Old Timers'),
    ('e71aafed-59c9-49cf-a6db-eb6c8e20fa0d', 'dos santos', '78c998c2-51bc-407d-980b-c7b011ecaec7', 'dos santos Lederatelier'),
    ('354499e4-0556-4977-b0da-796a9c4bb500', 'Zum schmutzigen Hobby', '19bb570a-98f5-4ed0-bfcd-d3b634ba77f3', 'Bar Zum schmutzigen Hobby'),
    ('98c2e54d-79c7-430e-9fdc-e0fc7a0e2766', 'Besenkammer-Bar', '33c06793-eec7-451e-99d6-fc058c05fc39', 'Besenkammer'),
    ('9e60ed81-e9fa-451c-bf5b-e0fb0b515638', 'Flax', '900c1da2-df51-4fa8-b21f-652edaf80028', 'FLAX Bar Weekendclub'),
    ('05339eb1-44e8-4031-a87d-9b6c3c94e398', 'ROB Berlin', 'dbe42685-17de-43b4-ac91-ed990e517f78', 'RoB'),
    ('2cc8a9f4-9ea3-4630-b702-f59df7704732', 'Gear Berlin', '1037a10e-0ea4-47d3-83b1-9468f5b19ea2', 'GEAR'),
    ('02bebd97-196c-4779-bf6d-7d7a1bf3f8e4', 'Incognito', '95390ba3-1eea-4514-b057-2e0c3418bbfe', 'Incognito Bar & Showpalast'),
    ('e8531555-fa23-4698-a841-9ea1acbe25a8', 'R&Co Berlin', '7f971168-a187-40dd-91c9-ad8a8fdb22e0', 'R&Co Berlin GmbH'),
    ('4bcb1435-0930-45f0-9dab-4549bdcf67f1', 'BKA Theater - Berliner Kabarett Anstalt', 'b957a875-6f50-4f7c-96a9-839c06966278', 'BKA-Theater'),
    ('f2697a1e-7b93-46e8-94c9-e029b7fc904a', 'Rub Addiction', '9f64ea65-b417-4665-8b0a-4561a5fbb7b1', 'RubAddiction Berlin'),
    ('53c9fc29-8024-4a55-ad1a-0f5665d869d6', 'Marienhof', 'b6814e07-5d56-4344-bdd3-dbdda745b37b', 'Café / Bar Marienhof'),
    ('4a333788-cc32-490d-a1f5-6ca954456eab', 'Hein & Fiete', '6126729e-3c45-4ad5-8f70-3da44ebb577d', 'LGBTQIA+ community centre Hein & Fiete'),
    ('51abd81a-f66b-44d0-91ce-6a7d6d695998', 'Aidshilfe Hamburg', '7b5f69fc-99db-44f0-a17d-a8f7dd242b3c', 'AIDS-Hilfe Hamburg e.V.'),
    ('d35fd3b2-eeed-44f0-b464-011f5ee8e6f3', 'Sonntags-Club Café', 'f9b01762-d8c2-49e7-8b81-59a584ab5327', 'Sonntags-Club e.V.'),
    ('016d6815-baf7-4449-ae3a-f48574c69255', 'Peitschenhandel', '3aaf0934-d619-4037-94b9-1c1ba4fa717d', 'gay-peitscht')
  ) x(keep_id, keep_name, drop_id, drop_name) loop
    select * into k from public.venues where id = p.keep_id;
    select * into d from public.venues where id = p.drop_id;
    -- Aidshilfe Hamburg has no number on either row; there the address decides.
    if k.name = p.keep_name and d.name = p.drop_name
       and k.duplicate_of_id is null and d.duplicate_of_id is null
       and k.review_status is distinct from 'archived'
       and k.closed_at is null and d.closed_at is null
       and (k.phone = d.phone
            or (k.phone is null and d.phone is null
                and split_part(k.address, ',', 1) = split_part(d.address, ',', 1))) then
      begin
        perform public._venue_merge_core(p.keep_id, p.drop_id, null);
        -- Three survivors hold a listing category ("Cafes") as address.
        if coalesce(k.address, '') !~ '\d' and d.address ~ '\d' then
          update public.venues set address = d.address where id = p.keep_id;
        end if;
        v_merged := v_merged + 1;
      exception when others then
        raise warning 'merge %<-% failed: %', p.keep_id, p.drop_id, sqlerrm;
      end;
    else
      raise notice 'skip %<-%: a row changed or is already merged', p.keep_id, p.drop_id;
    end if;
  end loop;
  raise notice 'venues merged: %', v_merged;

  -- Both Oldtimer rows had their own organisation, for the same bar.
  if exists (select 1 from public.venues where id = '5d7acc92-0963-41f3-8d2a-0d898651afcf'
               and duplicate_of_id = 'e044f531-54ad-46f3-bd80-3f14d0e75409')
     and exists (select 1 from public.organizations where id = '60162850-318b-48da-87d5-c5283f459783'
               and status = 'active' and duplicate_of_id is null)
     and exists (select 1 from public.organizations where id = 'a4ff7eaf-487d-4163-8ff4-a65a65d899c2'
               and name = 'The New Oldtimer' and duplicate_of_id is null) then
    begin
      perform public._organization_merge_core(
        '60162850-318b-48da-87d5-c5283f459783', 'a4ff7eaf-487d-4163-8ff4-a65a65d899c2', null);
    exception when others then
      raise warning 'organisation merge failed: %', sqlerrm;
    end;
  end if;

  -- decided_by makes guard_venue_category_detail accept the category; without it
  -- the guard returns to the one derived from the import records.
  update public.venues v
     set name = 'Sonntags-Club', category = 'community_center',
         description = 'Queer community centre with a café and regular groups and meetups.',
         enrichment_status = coalesce(v.enrichment_status, '{}'::jsonb) || jsonb_build_object('category_backfill',
           coalesce(v.enrichment_status->'category_backfill', '{}'::jsonb) || jsonb_build_object(
             'from', v.category, 'applied', 'community_center', 'status', 'applied',
             'source', 'merged_duplicate', 'decided_at', now(),
             'decided_by', 'migration:german_venue_phones_and_duplicates'))
   where v.id = 'd35fd3b2-eeed-44f0-b464-011f5ee8e6f3' and v.name = 'Sonntags-Club Café'
     and exists (select 1 from public.venues m
                  where m.id = 'f9b01762-d8c2-49e7-8b81-59a584ab5327' and m.duplicate_of_id = v.id);

  -- Aidshilfe Hamburg: the Hamburg area code was missing, so 2351990 was read as
  -- a Luedenscheid number. +49 40 2351990 per its Google Maps listing, sent by
  -- the owner on 2026-12-29. The venue had no number.
  update public.organizations set phone = '+49402351990'
   where id = 'de8c1e18-5ca9-4191-862f-36dba3f7ed27' and phone = '+492351990';
  update public.venues set phone = '+49402351990'
   where id = '51abd81a-f66b-44d0-91ce-6a7d6d695998' and phone is null;
end
$fix$;

do $verify$
begin
  if exists (select 1 from phone_fix f join public.venues v on v.id = f.id
              where f.tbl = 'venues' and v.phone = f.old_phone and v.duplicate_of_id is null) then
    raise exception 'a listed venue still has the wrong number';
  end if;
end
$verify$;
