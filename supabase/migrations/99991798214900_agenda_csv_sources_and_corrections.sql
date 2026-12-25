-- Queer event agendas list (CSV, 138 rows): new feeds, duplicates, corrections.
--
-- Every row of the list was compared with what queer.guide already holds.
-- Most sites were already covered (outxout, gaycities, HAZ, Milchjugend,
-- gaytravel4u, misterb&b, Visit Brussels, queersicht, 360°, bern.lgbt …) or are
-- editorial articles, aggregators, dead domains or bot-blocked. This file adds
-- what was missing and fixes what the comparison found wrong.
--
-- 1. Eight new agenda feeds, each checked on 2026-12-25:
--      tribe (The Events Calendar REST, upcoming counts):
--        villavida            Villa Vida, Vienna          (480 events)
--        london-lgbtq-centre  London LGBTQ+ Community Centre (25)
--        qalendar-cz          Qalendar, Prague             (92)
--        prague-pride-kc      Prague Pride community centre (123)
--      llm_page (server-rendered lists, no structured data):
--        tgns-agenda          TGNS Transgender Network Switzerland
--        kiki-events          Kiki gay parties, Zürich
--        sfstation-lgbtq      SF Station Bay Area LGBTQ calendar
--        eglsf-events         EGLSF LGBTIQ+ sports calendar (multi-country)
--    Events go through the normal pipeline (validate, dedup, review gate,
--    commit), so an event another source already has is matched, not added.
--
-- 2. Duplicate organizations, merged with the reversible merge core
--    (entity_merge_audit, unmerge_entities):
--      PINK CROSS Organisation Suisse des Gais -> Pink Cross
--      LOS – Lesbenorganisation Schweiz        -> Lesbenorganisation Schweiz – LOS
--      NYC Pride (The Official …), Heritage of Pride Inc. -> NYC Pride
--        (Heritage of Pride is NYC Pride's legal entity)
--      Budapest Pride (Rainbow Mission Foundation) -> Rainbow Mission Foundation (Budapest Pride)
--    The keeper inherits the duplicate's city where it had none.
--
-- 3. Missing websites, filled only where empty: EGLSF, Arcigay, Arosa Gay Ski
--    Week, Auckland Pride, Pride WA, Sydney Gay and Lesbian Mardi Gras, The LGBT
--    Community Center NYC, Tokyo Rainbow Pride (now Tokyo Pride, pride.tokyo),
--    Canada Pride (halifaxpride.com). Bangkok Pride: linktr.ee -> bangkokpride.org.
--
-- 4. Wrong edition dates, read on the official sites on 2026-12-25:
--      San Francisco Pride 2027: June 26–27 (stored as June 27–28, and as UTC
--        midnight, i.e. the afternoon before in San Francisco)
--      KASHISH 2027: June 2–6, Mumbai (stored as January 21–25)
--
-- 5. Duplicate festival brands, the 99991795778516 pattern (merged_into_id,
--    unlisted, slug redirect by trigger). Their 2027 edition is the same event
--    as the keeper's, so the event is merged too:
--      montreal-gay-pride     -> montreal-pride-fierte
--      turin-pride            -> torino-pride
--      vienna-gay-pride       -> vienna-gay-pride-regenbogenparade
--      budapest-gay-pride     -> budapest-pride
--      vancouver-pride-parade -> vancouver-pride
--    EuroPride 2027 and Torino Pride 2027 are the same week in Turin but stay
--    separate brands: EuroPride moves city every year.
--
-- 6. Festival brand dates were mirrored from their latest edition with
--    start_date::date, i.e. the UTC date. An edition stored at local midnight
--    in Europe (22:00/23:00 UTC the day before) gave the brand a start one day
--    early: 201 of 490 brands, e.g. Pink Apple "3–12 May" for 4–13 May 2027.
--    The mirror in run_festival_brand_link now uses the edition's own timezone,
--    and the brands are re-mirrored once. Pages read edition dates, so this
--    fixes the brand rows (sorting, admin, exports), not what readers saw.
--
-- Not changed, named: Marcha del Orgullo Buenos Aires 2027 is stored on
-- Sunday 7 November (the march is usually the first Saturday) and its website
-- is the 2025 city page; the official site does not answer, so neither is
-- guessed. Gay Ski Week Queenstown, Australian Pride Network and pinkseason.org
-- are dead domains; thegayagenda.fyi has shut down.

begin;

-- 1. Feeds ------------------------------------------------------------------
insert into public.event_agenda_feeds (slug, name, url, adapter, config, enabled, notes) values
  ('villavida', 'Villa Vida Wien', 'https://villavida.at/', 'tribe',
   '{"default_country":"AT","default_city":"Vienna","timezone":"Europe/Vienna","max_pages":12}', true,
   'Queer community centre (Rosa Lila Villa). TEC REST, 480 events on 2026-12-25.'),
  ('london-lgbtq-centre', 'London LGBTQ+ Community Centre', 'https://londonlgbtqcentre.org/whats-on/', 'tribe',
   '{"default_country":"GB","default_city":"London","timezone":"Europe/London","max_pages":4}', true,
   'TEC REST, 25 upcoming events on 2026-12-25.'),
  ('qalendar-cz', 'Qalendar (queer Prague)', 'https://www.qalendar.cz/', 'tribe',
   '{"default_country":"CZ","default_city":"Prague","timezone":"Europe/Prague","max_pages":6}', true,
   'Czech queer calendar. TEC REST, 92 upcoming events on 2026-12-25. Venues are ordinary places, not staged.'),
  ('prague-pride-kc', 'Prague Pride community centre', 'https://www.praguepride.com/kc-program/', 'tribe',
   '{"default_country":"CZ","default_city":"Prague","timezone":"Europe/Prague","max_pages":6}', true,
   'Prague Pride''s community centre programme. TEC REST, 123 upcoming events on 2026-12-25.'),
  ('tgns-agenda', 'TGNS Agenda', 'https://www.tgns.ch/de/agenda/', 'llm_page',
   '{"default_country":"CH","timezone":"Europe/Zurich","max_chunks":3}', true,
   'Trans/inter groups across Switzerland (Bern, Basel, Zürich). Server-rendered list.'),
  ('kiki-events', 'Kiki Zürich', 'https://www.kiki.events/', 'llm_page',
   '{"default_country":"CH","default_city":"Zürich","timezone":"Europe/Zurich","max_chunks":3}', true,
   'Gay party label. Squarespace page listing upcoming parties.'),
  ('sfstation-lgbtq', 'SF Station Bay Area LGBTQ events', 'https://www.sfstation.com/lgbtq/calendar/bay-area', 'llm_page',
   '{"default_country":"US","default_city":"San Francisco","timezone":"America/Los_Angeles","max_chunks":4}', true,
   'LGBTQ category of the SF Station calendar. Server-rendered list.'),
  ('eglsf-events', 'EGLSF event calendar', 'https://www.eglsf.info/events', 'llm_page',
   '{"max_chunks":4,"hint":"LGBTIQ+ sports tournaments and championships across Europe. Skip entries without a date."}', true,
   'European Gay and Lesbian Sport Federation calendar; multi-country, so no default city.')
on conflict (slug) do nothing;

-- 2. Duplicate organizations -------------------------------------------------
do $orgs$
declare
  r record;
begin
  for r in select * from (values
      ('06d8a697-3db2-4947-a6a6-8be7a1e216a7'::uuid, '37774a69-50a9-49ca-991a-94658a86309b'::uuid),
      ('97c3d491-3794-432b-b8ec-d7b66dac7574'::uuid, '6d29b68c-3447-424e-abae-1edb207e8ae0'::uuid),
      ('4d99ff62-8dfa-4907-9396-5e0023b76ea4'::uuid, '0a39164a-a63d-4ce7-aea9-3d6bb51bd6b1'::uuid),
      ('4d99ff62-8dfa-4907-9396-5e0023b76ea4'::uuid, '7b07d575-a887-448c-9f54-b1cc295e1d56'::uuid),
      ('986b259e-0da0-4c25-af66-ee21f1386211'::uuid, '9f5e16c5-211c-4ad9-a9d7-86399f7764d5'::uuid)
    ) v(keep_id, drop_id)
  loop
    if not exists (select 1 from public.organizations where id = r.keep_id and duplicate_of_id is null)
       or not exists (select 1 from public.organizations where id = r.drop_id and duplicate_of_id is null) then
      continue;
    end if;
    update public.organizations k
       set city_id = d.city_id, updated_at = now()
      from public.organizations d
     where k.id = r.keep_id and d.id = r.drop_id
       and k.city_id is null and d.city_id is not null;
    perform public._organization_merge_core(r.keep_id, r.drop_id, null);
  end loop;
end $orgs$;

-- 3. Websites ------------------------------------------------------------------
update public.organizations o
   set website = v.website, updated_at = now()
  from (values
    ('aa803f04-1d52-4a64-adaf-eb328dc98635'::uuid, 'https://www.eglsf.info/'),
    ('7b1f5c4c-7dd8-4381-9b79-23dccd713e84'::uuid, 'https://www.arcigay.it/'),
    ('293310bc-e483-4f82-87d6-68407b384958'::uuid, 'https://arosagayskiweek.com/'),
    ('07f05a7e-5df0-4cc0-95da-bf3e37958698'::uuid, 'https://www.aucklandpride.org.nz/'),
    ('98805c61-5743-488b-a040-f921656a3586'::uuid, 'https://pridewa.com.au/'),
    ('f55816f4-7eab-44b6-abe2-fc955c71fb92'::uuid, 'https://www.mardigras.org.au/'),
    ('97d4cfe2-2e51-498c-bee4-f218f322179c'::uuid, 'https://gaycenter.org/'),
    ('ca69379f-a0e8-4d62-b09d-9282606d78cd'::uuid, 'https://pride.tokyo/')
  ) v(id, website)
 where o.id = v.id and o.website is null and o.duplicate_of_id is null;

update public.festivals set website = 'https://halifaxpride.com/', updated_at = now()
 where slug = 'canada-pride' and website is null;
update public.festivals set website = 'https://bangkokpride.org/', updated_at = now()
 where slug = 'bangkok-pride' and website like '%linktr.ee%';
update public.festivals set website = 'https://mumbaiqueerfest.com/', updated_at = now()
 where slug = 'kashish-mumbai-international-queer-film-festival'
   and website = 'https://www.mumbaiqueerfest.com';

-- 4. Edition dates -------------------------------------------------------------
update public.events
   set start_date = '2027-06-26 00:00'::timestamp at time zone 'America/Los_Angeles',
       end_date   = '2027-06-27 23:59'::timestamp at time zone 'America/Los_Angeles',
       updated_at = now()
 where id = 'fcf6b2cf-703e-49d5-a8f9-fd562cf55740'
   and start_date = '2027-06-27 00:00:00+00';

update public.events
   set start_date = '2027-06-02 00:00'::timestamp at time zone 'Asia/Kolkata',
       end_date   = '2027-06-06 23:59'::timestamp at time zone 'Asia/Kolkata',
       updated_at = now()
 where id = '02c64695-451c-4c95-b317-0f793249dbe3'
   and start_date = '2027-01-21 00:00:00+00';

-- 5. Duplicate festival brands and their 2027 editions -------------------------
do $fest$
declare
  r record;
  v_keep uuid;
begin
  -- events: same 2027 edition on the duplicate brand -> keeper's edition
  for r in select * from (values
      ('f8e5d5e3-e831-475e-b1eb-477859c1f66f'::uuid, '02bb1033-bff4-433b-9784-9de21def7118'::uuid),
      ('4edc6d4c-d736-4221-afce-461098450b2c'::uuid, 'd686d7ca-c694-4364-871a-58624fd45579'::uuid),
      ('5416bbda-7c01-405b-95e6-7bc59eeb46a0'::uuid, 'a132eaf5-cef1-4dd8-b058-caf223b3903b'::uuid),
      ('42e97be1-fff5-4d09-af12-e5276a95d719'::uuid, '0da41bf9-6e08-487c-abef-e81ef0565cbd'::uuid),
      ('42e97be1-fff5-4d09-af12-e5276a95d719'::uuid, 'ff30e575-ca84-442f-b4ea-1de41e97dd4b'::uuid),
      ('b26a151d-9f54-47fd-a665-cc05917c5200'::uuid, '2c9d3fcb-586e-45de-92de-bd29a39726ac'::uuid)
    ) v(keep_id, drop_id)
  loop
    if exists (select 1 from public.events where id = r.keep_id and duplicate_of_id is null)
       and exists (select 1 from public.events where id = r.drop_id and duplicate_of_id is null) then
      perform public._event_merge_core(r.keep_id, r.drop_id, null);
    end if;
  end loop;

  -- brands
  for r in select * from (values
      ('montreal-gay-pride', 'montreal-pride-fierte'),
      ('turin-pride', 'torino-pride'),
      ('vienna-gay-pride', 'vienna-gay-pride-regenbogenparade'),
      ('budapest-gay-pride', 'budapest-pride'),
      ('vancouver-pride-parade', 'vancouver-pride')
    ) v(dup, keeper)
  loop
    select id into v_keep from public.festivals where slug = r.keeper and merged_into_id is null;
    if v_keep is null then continue; end if;
    update public.events set festival_id = v_keep, updated_at = now()
     where festival_id = (select id from public.festivals where slug = r.dup);
    update public.festivals
       set merged_into_id = v_keep, listed = false,
           unlisted_reason = 'duplicate of ' || r.keeper, updated_at = now()
     where slug = r.dup and merged_into_id is null;
  end loop;
end $fest$;

-- 6. Brand dates mirror the edition's local date --------------------------------
do $patch$
declare
  v_src text := pg_get_functiondef('public.run_festival_brand_link(integer)'::regprocedure);
  v_from text := 'start_date::date s,';
  v_from2 text := 'coalesce(end_date, start_date)::date e';
  v_to text := '(start_date at time zone coalesce(timezone, ''UTC''))::date s,';
  v_to2 text := '(coalesce(end_date, start_date) at time zone coalesce(timezone, ''UTC''))::date e';
  n1 int; n2 int;
begin
  if position(v_to in v_src) > 0 then
    return;
  end if;
  n1 := (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from);
  n2 := (length(v_src) - length(replace(v_src, v_from2, ''))) / length(v_from2);
  if n1 <> 1 or n2 <> 1 then
    raise exception 'run_festival_brand_link: expected one date mirror, found % / %', n1, n2;
  end if;
  execute replace(replace(v_src, v_from, v_to), v_from2, v_to2);
end $patch$;

update public.festivals f
   set start_date = x.s, end_date = x.e, updated_at = now()
  from (select distinct on (festival_id) festival_id,
               (start_date at time zone coalesce(timezone, 'UTC'))::date s,
               (coalesce(end_date, start_date) at time zone coalesce(timezone, 'UTC'))::date e
          from public.events
         where festival_id is not null and duplicate_of_id is null
         order by festival_id, start_date desc) x
 where f.id = x.festival_id
   and (f.start_date is distinct from x.s or f.end_date is distinct from x.e);

-- Postconditions -----------------------------------------------------------------
do $verify$
declare
  v_n int;
begin
  select count(*) into v_n from public.event_agenda_feeds
   where slug in ('villavida','london-lgbtq-centre','qalendar-cz','prague-pride-kc',
                  'tgns-agenda','kiki-events','sfstation-lgbtq','eglsf-events');
  if v_n <> 8 then
    raise exception 'expected 8 new agenda feeds, found %', v_n;
  end if;

  select count(*) into v_n from public.organizations
   where id in ('37774a69-50a9-49ca-991a-94658a86309b','6d29b68c-3447-424e-abae-1edb207e8ae0',
                '0a39164a-a63d-4ce7-aea9-3d6bb51bd6b1','7b07d575-a887-448c-9f54-b1cc295e1d56',
                '9f5e16c5-211c-4ad9-a9d7-86399f7764d5')
     and duplicate_of_id is null;
  if v_n <> 0 then
    raise exception '% duplicate organizations are still live', v_n;
  end if;

  select count(*) into v_n from public.festivals
   where slug in ('montreal-gay-pride','turin-pride','vienna-gay-pride','budapest-gay-pride','vancouver-pride-parade')
     and (merged_into_id is null or listed);
  if v_n <> 0 then
    raise exception '% duplicate festival brands are still live', v_n;
  end if;

  select count(*) into v_n from public.events e
    join public.festivals f on f.id = e.festival_id
   where f.merged_into_id is not null and e.duplicate_of_id is null
     and f.slug in ('montreal-gay-pride','turin-pride','vienna-gay-pride','budapest-gay-pride','vancouver-pride-parade');
  if v_n <> 0 then
    raise exception '% live editions still sit on a merged festival brand', v_n;
  end if;

  if position('at time zone coalesce(timezone' in
       regexp_replace(pg_get_functiondef('public.run_festival_brand_link(integer)'::regprocedure),
                      '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'run_festival_brand_link still mirrors the UTC date';
  end if;

  select count(*) into v_n
    from public.festivals f
    join lateral (select * from public.events e
                   where e.festival_id = f.id and e.duplicate_of_id is null
                   order by e.start_date desc limit 1) e on true
   where f.merged_into_id is null
     and f.start_date::date <> (e.start_date at time zone coalesce(e.timezone, 'UTC'))::date;
  if v_n <> 0 then
    raise exception '% festival brands still disagree with their edition''s local start date', v_n;
  end if;
end $verify$;

commit;
