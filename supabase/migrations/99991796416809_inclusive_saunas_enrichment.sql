-- Enrich the venues in Pink Ticket Travel's "These 9 sexy spots welcome queers
-- of all orientations & genders" (Paul Gallant, 2026-10-07):
-- https://www.pinktickettravel.com/Experiences/Dating-and-sex/article/inclusive-bathhouses-saunas-travel
-- Companion to 99991796414338_biggest_gay_saunas_enrichment (same source, same shape).
--
-- Measured on prod 2026-12-04:
--   * 9 of 10 venues existed (Pink Beach was already enriched by the companion
--     file); Night Spa Halifax was missing. Its point and postcode are from
--     OpenStreetMap, which lists it by name at 2199 Gottingen Street.
--   * Duplicates, each sharing address and phone or website: EROS x3 (one row
--     still at 2051 Market St, the location it left in 2022), Atlantide x2,
--     ClubSauna x2, Trafick x2 (one under the old club-trafick.com domain).
--     Bouti'X at Avenue de Tivoli 22a shares Trafick's phone but is the shop
--     next door and is left alone.
--   * KitKatClub, EROS and Trafick were filed as bar / sauna; all three are
--     clubs. KitKatClub carried the tag gay-bar.
--   * Older text was out of date: EROS still said private rooms are illegal in
--     San Francisco (the rule ended in 2020); SaunApolo 56 said "mainly for the
--     gay crowd" where the owner now runs it as an all-gender sauna.
--
-- Trafick absorbed a category=cruising duplicate before this file (the
-- 2026-10-13 cruising-merge finding); that gating question is NOT settled here.
-- No pair merged here involves a cruising row.

select set_config('app.actor', 'migration:inclusive_saunas_enrichment', false);

do $merge$
declare r record;
begin
  for r in
    select * from (values
      -- keep                                  drop
      (1,'2398bab8-3a46-4fac-82be-7a6356a302f4'::uuid,'90b13169-7019-453d-b331-23a9ac3b3b81'::uuid), -- EROS (132 Turk)
      (2,'2398bab8-3a46-4fac-82be-7a6356a302f4','7b0959ef-f181-4580-aa19-be47d722b5c1'),             -- EROS (old Market St)
      (3,'d92451bc-28fe-4229-81ea-a2358aee1bed','0604fdea-3a66-4c91-91ee-3cc3dc1f8e68'),             -- Atlantide
      (4,'3461fed0-668a-4861-9a69-79a35989eae0','ed73c764-fb44-42fc-ba3d-69b21bca8c96'),             -- ClubSauna
      (5,'abc3ea30-8b40-4e0c-8f6c-78af2693813d','233b204e-deac-4720-89c1-59546d8f9c0d')              -- Trafick
    ) t(n, keep_id, drop_id) order by n
  loop
    -- Soft precondition: a pair already merged, or absent, is skipped.
    if exists (select 1 from public.venues where id = r.drop_id and duplicate_of_id is null)
       and exists (select 1 from public.venues where id = r.keep_id and duplicate_of_id is null) then
      perform public.merge_venues(r.keep_id, r.drop_id);
    end if;
  end loop;
end
$merge$;

with e(id, name, category, address, postal_code, website, description, add_amenities, add_tags, drop_tags) as (values
  ('ca37fb3d-a7e5-4148-ae06-7f8274e96c4e'::uuid, null::text, null::text, '231 Mutual Street', null::text, 'https://oasisaqualounge.com/',
   'Sex club in a restored 19th-century mansion in downtown Toronto that was a gay bathhouse for decades. It centres swingers, especially women into women; higher prices and limits for solo men keep women from being crowded. Sapphic Aquatica nights are for women and trans guests. Trans guests pay the women''s rate, may come alone or as a couple, and the club has a zero-tolerance policy for transphobia.',
   array[]::text[], array['trans-friendly'], array[]::text[]),
  ('f927ca08-8486-46a7-825a-58f7baeb946c', 'SaunApolo 56', null, 'Rua Luciano Cordeiro 56 A', null, 'https://en.saunapolo56.pt/',
   'Portugal''s only all-gender sauna, owned and run by trans woman Kiki Pais de Sousa. Open to trans, gay, bi and lesbian guests and to open-minded straight people, swingers included; most guests are bisexual. Turkish bath, small pool, jacuzzi, private cabins, massage rooms, glory holes, a darkroom with a sling, an adult cinema and a bar. Unisex changing room; any attire is fine, and towels, flip-flops and masks are provided. Can be booked for private events.',
   array['steam-room','pool','hot-tub','private-cabins','darkroom'], array['trans-owned','trans-friendly'], array[]::text[]),
  ('2398bab8-3a46-4fac-82be-7a6356a302f4', 'EROS', 'club', '132 Turk Street', null, 'https://erossf.com/',
   'Queer sex club, running since 1992 and at 132 Turk Street since 2022. Open play space with video areas, bunks, cages, glory holes and a sling; it also hosts sex-education events. Outside theme nights the crowd is mostly gay and bi men; special events draw more women, trans men and kinksters. No street clothes past the locker room: most people wear a towel, jock or kink gear.',
   array['lockers'], array[]::text[], array[]::text[]),
  ('9b37a1ca-9a67-4e7e-866e-a1eda780adbb', null, null, '335 SE 99th Avenue', null, 'https://hawkspdx.com/',
   'Bathhouse that opened in 2012 as a gay men''s venue, closed its first location in 2020 and reopened here in 2022 with an all-gender policy. Lockers, dry sauna, steam room, a maze of private rooms and open play areas. Mondays and Wednesdays are men''s nights, Thursdays are Sapphic, Fridays mostly all-gender; Saturdays rotate between trans, kink and bear nights. Everyone is welcome on any night; outside theme nights the crowd skews male.',
   array['lockers','steam-room','private-cabins'], array['trans-friendly'], array[]::text[]),
  ('ae04d1d7-fbf5-47ca-8635-11cf2a33c271', null, null, null, null, null,
   'Gay sauna on three floors, about 2,000 m², with dry sauna, steam room, cinemas, darkroom, gym, bar and a tropical lounge; about 250 lockers and 50 cabins. Mondays to Wednesdays, and some Thursdays and Saturdays, it is open to guests of all genders and orientations; single women pay less, and straight men are present on those nights. Open non-stop on weekends.',
   array[]::text[], array[]::text[], array['gay-bar']),
  ('abc3ea30-8b40-4e0c-8f6c-78af2693813d', null, 'club', 'Avenue de Tivoli 22', null, 'https://trafick.ch/en/',
   'Libertine club and BDSM dungeon across the street from Pink Beach, with about 300 m² of play space on three levels, a dungeon and private cabins. It runs mostly on a heterosexual model, with rules designed so women can play safely with straight men or with each other; some gay cruisers come too.',
   array[]::text[], array[]::text[], array['sauna']),
  ('6a493cbb-0778-4a58-be39-9c09be91b58f', null, 'club', 'Köpenicker Straße 76 / Brückenstraße 1', null, null,
   'Techno club founded in 1994, known for sex-positive, queer-inclusive parties. Dress codes are strict; boundaries of gender and orientation are not. The weekly CarneBall Bizarre on Saturdays brings straight and queer crowds together.',
   array[]::text[], array['sex-positive'], array['gay-bar','bar']),
  ('3461fed0-668a-4861-9a69-79a35989eae0', 'ClubSauna.Berlin', null, null, null, 'https://clubsauna.berlin/en',
   'Queer sauna opened in 2025 by the team behind Boiler next door, in a former nightclub. Regular events by identity: flintasweat (women, lesbian, intersex, nonbinary, trans and agender people), tin* sweat (trans, intersex and nonbinary people) and a tin* party for trans men; foam and gender-mix parties are open to everyone. Lockers, steam room, dry sauna, foam room, bar, cubicles and dark spaces.',
   array['lockers','steam-room','darkroom','private-cabins','full-bar'], array['trans-friendly'], array[]::text[]),
  ('d92451bc-28fe-4229-81ea-a2358aee1bed', null, null, '13 Rue Parrot', '75012', 'https://atlantide-sauna.com/',
   'Paris''s first sauna for all orientations, founded in 1999 to bridge gay saunas and libertine clubs and to give queer and trans women a place too. Compact, with a separate women''s changing area, a bar, private and open play areas and a porn cinema. Its marketing leans toward gay men and swinging couples. Women pay less, solo or in a couple; the price follows how a guest presents at reception.',
   array['full-bar','private-cabins'], array[]::text[], array[]::text[])
)
update public.venues v set
  name          = coalesce(e.name, v.name),
  category      = coalesce(e.category, v.category),
  address       = coalesce(e.address, v.address),
  postal_code   = coalesce(e.postal_code, v.postal_code),
  website       = coalesce(e.website, v.website),
  description   = e.description,
  amenities     = (select array_agg(distinct a order by a) from unnest(coalesce(v.amenities, '{}') || e.add_amenities) a),
  tags          = (select coalesce(array_agg(distinct t order by t), '{}') from unnest(coalesce(v.tags, '{}') || e.add_tags) t
                   where t <> all (e.drop_tags)),
  enrichment_status = coalesce(v.enrichment_status, '{}'::jsonb) || jsonb_build_object('pinkticket_inclusive_saunas', jsonb_build_object(
    'source', 'https://www.pinktickettravel.com/Experiences/Dating-and-sex/article/inclusive-bathhouses-saunas-travel',
    'prior_description', v.description, 'at', now()))
from e where v.id = e.id;

insert into public.venues (name, slug, category, address, postal_code, city, city_id, latitude, longitude,
                           website, description, amenities, tags, data_source, enrichment_status)
select 'Night Spa', 'night-spa', 'sauna', '2199 Gottingen Street', 'B3K 3B5', 'Halifax', c.id, 44.65321190, -63.58492060,
       'https://www.nightspa.ca/',
       'Queer-owned, members-only bathhouse open to all genders; clothing optional. Opened in 2003 as a bathhouse for gay and bi men and became a mixed-gender club in 2022. Hot tub, sauna, showers, social and play areas and 15 private rooms. Theme nights include Masc parties (men, trans and nonbinary members), Femme and Themme parties (women, trans and nonbinary members), swingers, puppy-and-handler and 19-to-35 nights. Some nights are open to non-members, and there is a regular Kink Market and open-house tours.',
       array['hot-tub','private-cabins'], array['queer-friendly','sauna','clothing-optional','trans-friendly'], 'pinktickettravel',
       jsonb_build_object('pinkticket_inclusive_saunas', jsonb_build_object(
         'source', 'https://www.pinktickettravel.com/Experiences/Dating-and-sex/article/inclusive-bathhouses-saunas-travel',
         'location_source', 'https://www.openstreetmap.org (Night Spa, 2199 Gottingen Street)', 'at', now()))
from public.cities c
where c.id = '7d5056bf-1c95-4c42-b2ca-7d4538c7d64c'  -- Halifax, Nova Scotia (slug halifax)
  and not exists (select 1 from public.venues where slug = 'night-spa' or address ilike '2199 Gottingen%');

do $verify$
declare v_bad int;
begin
  -- Hard on the state this file reaches, soft on rows a partial database lacks.
  -- P1: no pair whose both sides exist is left with both sides live.
  select count(*) into v_bad
  from (values
    ('2398bab8-3a46-4fac-82be-7a6356a302f4'::uuid,'90b13169-7019-453d-b331-23a9ac3b3b81'::uuid),
    ('2398bab8-3a46-4fac-82be-7a6356a302f4','7b0959ef-f181-4580-aa19-be47d722b5c1'),
    ('d92451bc-28fe-4229-81ea-a2358aee1bed','0604fdea-3a66-4c91-91ee-3cc3dc1f8e68'),
    ('3461fed0-668a-4861-9a69-79a35989eae0','ed73c764-fb44-42fc-ba3d-69b21bca8c96'),
    ('abc3ea30-8b40-4e0c-8f6c-78af2693813d','233b204e-deac-4720-89c1-59546d8f9c0d')
  ) t(keep_id, drop_id)
  join public.venues k on k.id = t.keep_id and k.duplicate_of_id is null
  join public.venues d on d.id = t.drop_id and d.duplicate_of_id is null;
  if v_bad <> 0 then raise exception 'P1 failed: % pairs still both live', v_bad; end if;

  -- P2: every live target row carries the new text.
  select count(*) into v_bad from public.venues where duplicate_of_id is null and id in (
    'ca37fb3d-a7e5-4148-ae06-7f8274e96c4e','f927ca08-8486-46a7-825a-58f7baeb946c','2398bab8-3a46-4fac-82be-7a6356a302f4',
    '9b37a1ca-9a67-4e7e-866e-a1eda780adbb','ae04d1d7-fbf5-47ca-8635-11cf2a33c271','abc3ea30-8b40-4e0c-8f6c-78af2693813d',
    '6a493cbb-0778-4a58-be39-9c09be91b58f','3461fed0-668a-4861-9a69-79a35989eae0','d92451bc-28fe-4229-81ea-a2358aee1bed')
    and not (enrichment_status ? 'pinkticket_inclusive_saunas');
  if v_bad <> 0 then raise exception 'P2 failed: % live target rows not enriched', v_bad; end if;

  -- P3: KitKatClub no longer reads as a gay bar.
  if exists (select 1 from public.venues where id = '6a493cbb-0778-4a58-be39-9c09be91b58f'
             and (category <> 'club' or 'gay-bar' = any (coalesce(tags, '{}')))) then
    raise exception 'P3 failed: KitKatClub still filed as a bar';
  end if;

  -- P4: Night Spa exists wherever Halifax does.
  if exists (select 1 from public.cities where id = '7d5056bf-1c95-4c42-b2ca-7d4538c7d64c')
     and not exists (select 1 from public.venues where duplicate_of_id is null
                     and (slug = 'night-spa' or address ilike '2199 Gottingen%')) then
    raise exception 'P4 failed: Night Spa missing';
  end if;
end
$verify$;
