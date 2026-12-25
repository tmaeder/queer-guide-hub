-- Second search over the presumed_closed venues that 99991798237854 left open (2026-12-25).
--
-- Of 28:
--   13 closed or relocated, with a source             -> CMS-only history
--    3 found operating                                -> open
--    1 (Shibuya 246, Tokyo) operating, duplicate of a live row at the same address -> merged
--   11 not settled                                    -> left presumed_closed
-- The Red Indian is held twice; the second row (Red Indian Boy Bar) was still
-- shown as open although it is the same closed bar, so it is closed too.
--
-- closed_on stays empty where no source gives a date. Each venue is written once:
-- a second update of the same row in a transaction re-checks its foreign keys.

select set_config('app.actor', 'migration:99991798238773_presumed_closed_review_2', true);

do $pc$
begin
  if exists (select 1 from public.venues k, public.venues d
              where k.id = '51c7c682-49be-4c2f-b294-a46005df5400' and d.id = '81114568-bbb7-47ce-8d02-2849408290da'
                and k.duplicate_of_id is null and d.duplicate_of_id is null
                and d.closure_status = 'presumed_closed') then
    perform public._venue_merge_core('51c7c682-49be-4c2f-b294-a46005df5400', '81114568-bbb7-47ce-8d02-2849408290da', null);
  else
    raise notice 'skip Shibuya 246 merge: a row is missing, moved or already merged';
  end if;

  update public.venues v
     set closure_status = x.status, closed_on = x.closed_on, closed_on_precision = x.p,
         closure_source = x.source, needs_attention = false, updated_at = now()
    from (values
      -- El Mozo, Bogotá
      ('d552b38a-1f5b-4b02-a6b6-a4b35ce05d1b'::uuid, 'permanently_closed', null::date, null::text,
       'https://bogota.gaycities.com/bars/309647-el-mozo'),
      -- Parabel Club, Freiburg: Tanzbar Puzzles opened there in October 2014
      ('3c72fc7d-f6a6-49c7-a14e-fd01b99fdff2', 'permanently_closed', date '2014-01-01', 'year',
       'https://bz-ticket.de/parabel-club-geschlossen-freiburg'),
      -- Community Wine Bar, Portland
      ('9fc6a0d9-7dbf-4424-bab0-4a81001e6b5d', 'permanently_closed', date '2025-04-27', 'day',
       'https://queersocialclub.com/events-portland/community-wine-bars-last-day-open-'),
      -- Craft Bier Bar, Braunschweig
      ('7a9aa97d-4aa9-4128-8d16-1ecd1cf730e7', 'permanently_closed', null, null,
       'https://untappd.com/v/craft-bier-bar-braunschweig/5486589'),
      -- At the Beach Tanning, Los Angeles
      ('f0969a6b-d32b-450a-99b5-e8dea5dd4f36', 'permanently_closed', null, null,
       'https://www.mapquest.com/us/california/at-the-beach-415690492'),
      -- King of Clubs, Mountain View
      ('d864b97f-c82e-4318-8b4f-649ebc08d2e4', 'permanently_closed', null, null,
       'https://sanjose.gaycities.com/bars/48-king-of-clubs'),
      -- Generation Bar, Hamburg
      ('597a4f73-2103-4023-a78e-b35b34989a1e', 'permanently_closed', date '2024-01-01', 'year',
       'https://hamburg.t-online.de/region/hamburg/id_100429286/hamburg-beliebte-bar-schliesst-ueberraschend-nachfolge-schon-klar.html'),
      -- Greater Fort Lauderdale Pride: voted to dissolve
      ('f3416188-74ad-4225-bec5-09cb57da55f9', 'permanently_closed', date '2025-02-01', 'month',
       'https://qvegas.com/articles/view/how-to-build-a-pride-that-survives'),
      -- The Red Indian, Hua Hin (both rows)
      ('a19e93d5-5590-4ae0-bed9-46c62fbeb254', 'permanently_closed', null, null,
       'https://www.tripadvisor.com/Attraction_Review-g297922-d16744988-Reviews-Red_Indian_Boy_Bar-Hua_Hin_Prachuap_Khiri_Khan_Province.html'),
      ('9505b83f-9d49-47d2-b087-dbf9f5c22e0e', 'permanently_closed', null, null,
       'https://www.tripadvisor.com/Attraction_Review-g297922-d16744988-Reviews-Red_Indian_Boy_Bar-Hua_Hin_Prachuap_Khiri_Khan_Province.html'),
      -- Ajito, Sendai: now in Ueno, Tokyo (already a venue)
      ('387cb464-2f89-41b4-ab00-302cf164e005', 'relocated', null, null, 'https://joooint.com/ja/shops/1894-ajito'),
      -- Hu Tong, Hong Kong: now HuTong Club on Shanghai Street (already a venue)
      ('288bcbd2-b78d-47f3-947c-85c15df4b2f3', 'relocated', null, null, 'https://www.travelgay.com/venue/hutong-sauna'),
      -- House of Male, Chiang Mai: left Chotana Road (new address already a venue)
      ('6fe382c4-868d-4ad4-84ab-1f0744802bd9', 'relocated', date '2021-04-01', 'month',
       'https://www.gay-in-chiangmai.com/news/tag/house-of-male/'),
      -- Xstatic, Springfield: moved to Dwight Street as The X-Room
      ('0a3fa350-3b15-4bde-8378-860a48381cec', 'relocated', null, null, 'https://www.yelp.com/biz/the-x-room-springfield')
    ) x(id, status, closed_on, p, source)
   where v.id = x.id and v.duplicate_of_id is null
     and (v.closure_status = 'presumed_closed'
          or (v.id = '9505b83f-9d49-47d2-b087-dbf9f5c22e0e' and v.closure_status = 'open'));

  -- Without a sighting run_venue_closure_decision would close these again on the
  -- next failed link check.
  insert into public.venue_sources (venue_id, source_slug, source_entity_id, source_url, payload,
                                    confidence, is_primary, first_seen_at, last_seen_at)
  select v.id, 'web-check-2026-12', v.id::text, x.source, jsonb_build_object('note', x.note), 0.7, false, now(), now()
    from (values
      ('c406bf8c-0383-4ffa-885c-72567bc252ed'::uuid, 'https://bloominthedesert.org/wp-content/uploads/2026/03/March-29-2026-Choir_compressed.pdf', 'order of worship March 2026, same address'),
      ('74e87f5e-5ac3-46c4-a21e-e9f7f18017fb', 'https://www.gotobermuda.com/event/karaoke-thursdays-at-pickled-onion/1174', 'tourist board lists weekly events'),
      ('19ae6f01-43b1-4673-ad0e-c8dac87fc45b', 'https://pride-duesseldorf.com/', 'association site is live; organised a demonstration in February 2025')
    ) x(id, source, note)
    join public.venues v on v.id = x.id
   where v.duplicate_of_id is null and v.closure_status = 'presumed_closed'
  on conflict (source_slug, source_entity_id) do nothing;

  update public.venues v
     set closure_status = 'open', needs_attention = false, updated_at = now(),
         website = case when v.website = 'http://prideduesseldorf.com' then 'https://pride-duesseldorf.com/' else v.website end,
         url_status = case when v.website = 'http://prideduesseldorf.com' then null else v.url_status end
   where v.id in ('c406bf8c-0383-4ffa-885c-72567bc252ed', '74e87f5e-5ac3-46c4-a21e-e9f7f18017fb', '19ae6f01-43b1-4673-ad0e-c8dac87fc45b')
     and v.duplicate_of_id is null and v.closure_status = 'presumed_closed';
end
$pc$;

do $verify$
declare
  v_bad int;
begin
  select count(*) into v_bad
    from public.venues v join public.venue_sources s on s.venue_id = v.id and s.source_slug = 'web-check-2026-12'
   where v.duplicate_of_id is null and v.closure_status = 'presumed_closed';
  if v_bad <> 0 then
    raise exception 'P1 failed: % reopened venue(s) still presumed closed', v_bad;
  end if;

  select count(*) into v_bad
    from public.venues
   where id in ('d552b38a-1f5b-4b02-a6b6-a4b35ce05d1b', '3c72fc7d-f6a6-49c7-a14e-fd01b99fdff2', '9fc6a0d9-7dbf-4424-bab0-4a81001e6b5d',
                '7a9aa97d-4aa9-4128-8d16-1ecd1cf730e7', 'f0969a6b-d32b-450a-99b5-e8dea5dd4f36', 'd864b97f-c82e-4318-8b4f-649ebc08d2e4',
                '597a4f73-2103-4023-a78e-b35b34989a1e', 'f3416188-74ad-4225-bec5-09cb57da55f9',
                'a19e93d5-5590-4ae0-bed9-46c62fbeb254', '9505b83f-9d49-47d2-b087-dbf9f5c22e0e',
                '387cb464-2f89-41b4-ab00-302cf164e005', '288bcbd2-b78d-47f3-947c-85c15df4b2f3',
                '6fe382c4-868d-4ad4-84ab-1f0744802bd9', '0a3fa350-3b15-4bde-8378-860a48381cec')
     and duplicate_of_id is null and closure_status in ('permanently_closed', 'relocated')
     and (closed_at is null or seo_indexable);
  if v_bad <> 0 then
    raise exception 'P2 failed: % closed venue(s) without closed_at or still indexable', v_bad;
  end if;
end
$verify$;
