-- German phone numbers stored with the calling code twice, and the duplicate
-- venues they kept apart.
--
-- "49 030 23638818" (no plus, trunk 0 kept) is an international number, but
-- canonicalize_phone read it as a national one: German area codes can start
-- with 49 (04902 Jemgum), so the digits pass the national pattern, and the
-- result was +49 49030 23638818. 42 live venues and 5 organisations carry such
-- a number, 31 of the venues from outxout. Two different phone numbers veto a
-- venue match, so many of them sat beside their own copy (Cafe Kalwil,
-- Berghain, Prinzknecht, read 2026-12-29).
--
-- 1. canonicalize_phone reads 490 + area code as 49 + trunk 0 + area code, in
--    national and in already stored (+49 490 ...) form.
--    Real 0490x numbers stay as they are: a subscriber number never starts with
--    0, and those numbers are shorter than 12 digits.
-- 2. Stored numbers are corrected.
-- 3. 18 pairs, each read by hand (same street address or coordinates, same
--    number, same name), are merged. Reversible with unmerge_venues.
--    Hein & Fiete had two addresses; the owner confirmed Pulverteich 21, which
--    is the one the survivor has. Lange Reihe 30-32 is Aidshilfe Hamburg.
--    That was listed twice as well (same name and address, neither row has a
--    phone number) and is merged too.
--    Sonntags-Club / Sonntags-Club Cafe and Peitschenhandel / gay-peitscht are
--    one place each, decided by the owner: 21 merges in total. The cafe row of
--    the Sonntags-Club holds the events, hours and organisation, so it survives
--    and takes the name and category of the community centre.
--    RoB / Frontplay stay separate: two brands that only share the number.

set local lock_timeout = '15s';

do $patch$
declare
  v_fn  constant regprocedure := 'public.canonicalize_phone(text,text)'::regprocedure;
  v_old constant text := $a$  if length(d) < 5 or length(d) > 17 then$a$;
  v_new constant text := $b$  if (intl and d ~ '^49490[1-9]') or (not intl and v_cc = 'DE' and d ~ '^490[1-9]') then
    nsn := substr(d, case when intl then 6 else 4 end);
    if (substr(nsn, 2, 1) = '0' or length(nsn) >= 9)
       and exists (select 1 from public.phone_country_rules p
                    where p.country_code = 'DE' and nsn ~ ('^(?:' || p.nsn_pattern || ')$')) then
      return jsonb_build_object('verdict', 'ok', 'e164', '+49' || nsn,
                                'country', 'DE', 'reason', 'repeated_calling_code');
    end if;
  end if;

  if length(d) < 5 or length(d) > 17 then$b$;
  -- functiondef-assert-ok: v_def (raw) is only rewritten by replace() and executed; every check runs on comment-stripped v_code.
  v_def text := pg_get_functiondef(v_fn);
  v_code text := regexp_replace(v_def, '--[^\n]*', '', 'g');
begin
  if position('repeated_calling_code' in v_code) > 0 then return; end if;
  if (length(v_code) - length(replace(v_code, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'canonicalize_phone: expected exactly one length check';
  end if;
  execute replace(v_def, v_old, v_new);
end
$patch$;

do $fix$
declare
  t text;
  p record;
  k public.venues%rowtype;
  d public.venues%rowtype;
  n int;
  v_merged int := 0;
begin
  perform set_config('app.actor', 'migration:venue_repeated_calling_code', true);

  foreach t in array array['venues', 'organizations', 'hotels'] loop
    execute format(
      $q$update public.%I set phone = public.canonicalize_phone(phone, 'DE')->>'e164'
          where phone ~ '^\+49490'
            and public.canonicalize_phone(phone, 'DE')->>'reason' = 'repeated_calling_code'$q$, t);
    get diagnostics n = row_count;
    raise notice '% phones corrected: %', t, n;
  end loop;

  for p in select * from (values
    ('49e8ed01-ab7a-4d6a-b01a-df6aff089b2c'::uuid, 'f3ab67a1-d8cb-45da-9c48-47f1e608b769'::uuid), -- Cafe Kalwil
    ('1eda4bee-653b-4d0e-939d-a62fe11aff31', 'f66ea15c-b3ca-4f1d-a4e5-5b0e2391623a'), -- Berghain
    ('38c2c5fe-e097-4179-bfdf-70609c626ca1', 'd31516bb-c20e-468b-8b53-1771013eef06'), -- Prinzknecht
    ('f4fd2581-35cd-44f3-9feb-6a3e48b85f25', '74bbe3b5-f791-46f2-9266-6b59a902c08d'), -- Boxer
    ('e044f531-54ad-46f3-bd80-3f14d0e75409', '5d7acc92-0963-41f3-8d2a-0d898651afcf'), -- Der neue Oldtimer
    ('e71aafed-59c9-49cf-a6db-eb6c8e20fa0d', '78c998c2-51bc-407d-980b-c7b011ecaec7'), -- dos santos
    ('354499e4-0556-4977-b0da-796a9c4bb500', '19bb570a-98f5-4ed0-bfcd-d3b634ba77f3'), -- Zum schmutzigen Hobby
    ('c7a18ee3-9f83-474e-bce4-85214a046d20', '8bd4f788-1b80-4c36-b50c-756930cad3bc'), -- Die Busche
    ('98c2e54d-79c7-430e-9fdc-e0fc7a0e2766', '33c06793-eec7-451e-99d6-fc058c05fc39'), -- Besenkammer
    ('9e60ed81-e9fa-451c-bf5b-e0fb0b515638', '900c1da2-df51-4fa8-b21f-652edaf80028'), -- Flax
    ('05339eb1-44e8-4031-a87d-9b6c3c94e398', 'dbe42685-17de-43b4-ac91-ed990e517f78'), -- RoB
    ('2cc8a9f4-9ea3-4630-b702-f59df7704732', '1037a10e-0ea4-47d3-83b1-9468f5b19ea2'), -- Gear
    ('02bebd97-196c-4779-bf6d-7d7a1bf3f8e4', '95390ba3-1eea-4514-b057-2e0c3418bbfe'), -- Incognito
    ('e8531555-fa23-4698-a841-9ea1acbe25a8', '7f971168-a187-40dd-91c9-ad8a8fdb22e0'), -- R&Co
    ('4bcb1435-0930-45f0-9dab-4549bdcf67f1', 'b957a875-6f50-4f7c-96a9-839c06966278'), -- BKA Theater
    ('f2697a1e-7b93-46e8-94c9-e029b7fc904a', '9f64ea65-b417-4665-8b0a-4561a5fbb7b1'), -- Rub Addiction
    ('53c9fc29-8024-4a55-ad1a-0f5665d869d6', 'b6814e07-5d56-4344-bdd3-dbdda745b37b'), -- Marienhof
    ('4a333788-cc32-490d-a1f5-6ca954456eab', '6126729e-3c45-4ad5-8f70-3da44ebb577d'), -- Hein & Fiete
    ('51abd81a-f66b-44d0-91ce-6a7d6d695998', '7b5f69fc-99db-44f0-a17d-a8f7dd242b3c'), -- Aidshilfe Hamburg
    ('d35fd3b2-eeed-44f0-b464-011f5ee8e6f3', 'f9b01762-d8c2-49e7-8b81-59a584ab5327'), -- Sonntags-Club
    ('016d6815-baf7-4449-ae3a-f48574c69255', '3aaf0934-d619-4037-94b9-1c1ba4fa717d')  -- Peitschenhandel
  ) x(keep_id, drop_id) loop
    select * into k from public.venues where id = p.keep_id;
    select * into d from public.venues where id = p.drop_id;
    if k.id is null or d.id is null or k.duplicate_of_id is not null or d.duplicate_of_id is not null
       or k.review_status is not distinct from 'archived' or k.phone is distinct from d.phone then
      raise notice 'skip %<-%: a row changed or is already merged', p.keep_id, p.drop_id;
      continue;
    end if;
    perform public._venue_merge_core(p.keep_id, p.drop_id, null);
    v_merged := v_merged + 1;
    -- Four survivors hold a listing category ("Cafes", "Danceclubs") as address.
    if coalesce(k.address, '') !~ '\d' and d.address ~ '\d' then
      update public.venues set address = d.address where id = p.keep_id;
    end if;
  end loop;
  raise notice 'venues merged: %', v_merged;

  -- decided_by makes guard_venue_category_detail accept the category; without it
  -- the guard returns to the one derived from the import records.
  update public.venues v
     set name = 'Sonntags-Club', category = 'community_center',
         description = 'Queer community centre with a café and regular groups and meetups.',
         enrichment_status = coalesce(v.enrichment_status, '{}'::jsonb) || jsonb_build_object('category_backfill',
           coalesce(v.enrichment_status->'category_backfill', '{}'::jsonb) || jsonb_build_object(
             'from', v.category, 'applied', 'community_center', 'status', 'applied',
             'source', 'merged_duplicate', 'decided_at', now(),
             'decided_by', 'migration:venue_repeated_calling_code'))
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
declare
  r record;
  v_got text;
begin
  for r in select * from (values
    ('49 030 23638818', '+493023638818'),
    ('+494903023638818', '+493023638818'),
    ('49 0172 8121643', '+491728121643'),
    ('+4949040240333', '+4940240333'),
    ('+49 030 23638818', '+493023638818'),
    ('030 23638818', '+493023638818'),
    ('04902 912345', '+494902912345'),
    ('+494902912345', '+494902912345')
  ) x(raw, want) loop
    v_got := public.canonicalize_phone(r.raw, 'DE')->>'e164';
    if v_got is distinct from r.want then
      raise exception 'phone %: got %, expected %', r.raw, v_got, r.want;
    end if;
  end loop;
  if exists (select 1 from public.venues
              where phone ~ '^\+49490'
                and public.canonicalize_phone(phone, 'DE')->>'reason' = 'repeated_calling_code') then
    raise exception 'a venue still has a repeated calling code';
  end if;
end
$verify$;
