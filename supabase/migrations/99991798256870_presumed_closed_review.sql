-- Decide the presumed_closed venues that a web search could settle (2026-12-25).
--
-- 60 venues were presumed_closed: a machine guess from a dead website and no
-- recent source. Each was searched by name and address. Predigerhof is handled
-- in 99991798256868; of the other 59:
--   17 closed, relocated or renamed, with a source      -> CMS-only history
--    2 duplicates of a live row at the same address     -> merged (Hessenhuis, Sauna Camões)
--   11 found operating                                  -> open
--    1 (The Canvas Bar) no sign of closure: our stored link was malformed -> unknown
--   28 not settled                                      -> left presumed_closed
-- The two merged places count as operating too. The second Splash row is merged
-- into the first, so it is one of the 17.
--
-- Reopened rows get a venue_sources sighting. Without it run_venue_closure_decision
-- would close them again the next time the link check fails; with it the job waits
-- its usual 90 days.
--
-- closed_on stays empty where the sources give no date or disagree beyond a decade.

select set_config('app.actor', 'migration:99991798256870_presumed_closed_review', true);

do $pc$
declare
  p record;
begin
  -- The second Hessenhuis row is the Antwerp bar filed under Essen, Germany
  -- (an address in Antwerpen, a Belgian phone number, a German postcode). A merge
  -- across countries is refused, so it moves to Antwerp first.
  update public.venues d
     set city_id = c.id, country_id = c.country_id, city = c.name, country = 'BE',
         state = null, postal_code = null, updated_at = now()
    from public.venues k join public.cities c on c.id = k.city_id
   where d.id = '370a3c1c-4b00-46a5-b3d5-62cdcde1905e' and d.duplicate_of_id is null
     and d.closure_status = 'presumed_closed' and d.country = 'DE'
     and k.id = '1dc62968-17ed-48c2-811b-6a2891738829' and k.duplicate_of_id is null
     and k.country = 'BE' and c.country_id = k.country_id;

  for p in
    select * from (values
      ('1dc62968-17ed-48c2-811b-6a2891738829'::uuid, '370a3c1c-4b00-46a5-b3d5-62cdcde1905e'::uuid), -- Hessenhuis, Antwerp
      ('37c649ab-589b-48cb-b159-2073fe8a1fd6'::uuid, 'c84a1068-9b87-43a4-887c-5d23bf6580e5'::uuid), -- Sauna Camões, Porto
      ('7e321201-fcc4-4f69-9938-379e60ac1dc3'::uuid, 'ed78ddd2-c7eb-4662-8dbf-cc3cf54e10ae'::uuid)  -- Splash, Thessaloniki
    ) t(keep_id, drop_id)
  loop
    if exists (select 1 from public.venues k, public.venues d
                where k.id = p.keep_id and d.id = p.drop_id
                  and k.duplicate_of_id is null and d.duplicate_of_id is null
                  and d.closure_status = 'presumed_closed') then
      perform public._venue_merge_core(p.keep_id, p.drop_id, null);
    else
      raise notice 'skip merge %<-%', p.keep_id, p.drop_id;
    end if;
  end loop;

  update public.venues v
     set closure_status = x.status, closed_on = x.closed_on, closed_on_precision = x.p,
         opened_on = coalesce(v.opened_on, x.opened_on),
         opened_on_precision = case when v.opened_on is null then x.op else v.opened_on_precision end,
         closure_source = x.source, needs_attention = false, updated_at = now()
    from (values
      -- Borderline, Basel
      ('a16f2f14-9db6-4d70-a98b-c925099da56f'::uuid, 'permanently_closed', date '2025-05-31', 'day', null::date, null::text,
       'https://www.baseljetzt.ch/ende-einer-aera-das-borderline-schliesst-ende-mai-seine-tueren/347604'),
      -- Bar Berlin, part of The Hoist, London
      ('b4917314-0fca-467d-a8f8-40096c6510d7', 'permanently_closed', date '2016-12-01', 'month', null, null,
       'https://www.lgbthistoryuk.org/wiki/Timeline_of_London_Bars_and_Clubs'),
      -- G-A-Y Late, London
      ('d2bbe672-bae1-4a5d-9882-371612114fd2', 'permanently_closed', date '2023-12-10', 'day', null, null,
       'https://thepinknews.com/2023/11/25/g-a-y-late-closure-jeremy-joseph-london-lgbtq'),
      -- Loafers, Cork
      ('05955826-fd4b-4c6a-9c73-1ab947cea82f', 'permanently_closed', date '2015-05-01', 'month', date '1983-01-01', 'year',
       'https://www.irishexaminer.com/news/arid-20328664.html'),
      -- Eagle, Boston: sources say 2020 or early 2021
      ('c0396ca9-d2ad-4982-b26a-1061d1198f81', 'permanently_closed', date '2020-01-01', 'decade', null, null,
       'https://bostonrestaurants.blogspot.com/2022/10/the-kartal-opens-in-bostons-south-end.html'),
      -- Bar Cargo, Chicago
      ('270e62f7-a2b2-46c9-95f6-c11bb889c39c', 'permanently_closed', date '2024-12-01', 'month', null, null,
       'https://www.timeout.com/chicago/news/six-chicago-restaurant-closures-you-should-know-about-110624'),
      -- Metro Entertainment Complex, Jacksonville
      ('9eb89f5a-5510-438b-af01-6b7611c82cc5', 'permanently_closed', date '2021-08-01', 'month', date '1993-01-01', 'year',
       'https://www.news4jax.com/community/2021/08/24/metro-entertainment-complex-to-close-doors-this-weekend-after-28-years'),
      -- AsiaSF, San Francisco
      ('30eb3e80-180f-4c64-bbdd-d0d9db7c050a', 'permanently_closed', date '2024-03-31', 'day', null, null,
       'https://www.ktvu.com/news/san-franciscos-asiasf-to-close-in-march'),
      -- Cobalt, Washington
      ('f47784dc-20f8-4add-b1b6-f641325227b2', 'permanently_closed', date '2019-03-01', 'month', null, null,
       'https://www.metroweekly.com/2019/03/dc-loses-another-gay-nightclub-cobalt-closes/'),
      -- Health Trust housing services: programmes handed to other providers
      ('7e3f724a-2ae1-45ad-a3b3-a338974fcb17', 'permanently_closed', date '2024-07-01', 'month', null, null,
       'https://healthtrust.org/2024/07/01/the-health-trust-announces-final-transition-of-services-to-new-providers/'),
      -- Beefcakes, Cape Town
      ('e7c5248c-d0de-459d-8f1b-0926217eeddd', 'permanently_closed', null, null, null, null,
       'https://www.travelgay.com/venue/beefcakes-cape-town'),
      -- Tabu, Philadelphia: now 254 (already a venue)
      ('b637ec59-ca3a-4332-a5e8-18a5c08c73da', 'renamed', date '2024-10-01', 'month', null, null,
       'https://epgn.com/2024/10/30/tabu-has-rebranded-as-254-will-those-who-left-go-back'),
      -- M+M Bar, Innsbruck: now The Vault, new operator
      ('334cce8e-6aad-4fbc-b150-497552794bd1', 'renamed', date '2026-01-01', 'year', null, null,
       'https://all-inn.at/en/bars-in-innsbruck/'),
      -- Boys Bar, Bucharest: now Iub Bar (already a venue)
      ('9b1589d5-f821-44a1-ae01-9343d8691543', 'renamed', null, null, null, null, 'https://www.travelgay.com/venue/iub-bar'),
      -- Pamela's, San Juan: later Numero Uno Beach Bar
      ('6c89b474-e9e9-4dd7-83ea-1e510acfd96e', 'renamed', null, null, null, null,
       'https://www-lonelyplanet-com-6c06.imagizer.com/puerto-rico/san-juan/restaurants/numero-uno-beach-bar/a/poi-eat/373217/358130'),
      -- Splash, Thessaloniki: moved, now AquaSplash (already a venue)
      ('7e321201-fcc4-4f69-9938-379e60ac1dc3', 'relocated', null, null, null, null,
       'https://www.gayout.com/europe/greece/thessaloniki/saunas')
    ) x(id, status, closed_on, p, opened_on, op, source)
   where v.id = x.id and v.duplicate_of_id is null and v.closure_status = 'presumed_closed';

  insert into public.venue_sources (venue_id, source_slug, source_entity_id, source_url, payload,
                                    confidence, is_primary, first_seen_at, last_seen_at)
  select v.id, 'web-check-2026-12', v.id::text, x.source, jsonb_build_object('note', x.note), 0.7, false, now(), now()
    from (values
      ('f4c8291d-1527-4d63-91fd-4ded66eda1cb'::uuid, 'https://amerlinghaus.at/programm/', 'programme lists December 2026 events'),
      ('67a7b43f-2e89-49d1-9666-98590bea4694', 'https://www.gayout.com/south-america/brazil/salvador/saunas/clube-rio-s-for-man', 'visitor reviews from May and June 2026'),
      ('f6024725-a75b-4650-b0de-ec9be275bbc6', 'https://www.festivalsindeutschland.de/festival/csd-aschaffenburg', 'organises CSD Aschaffenburg, June 2026'),
      ('3b3f1d0c-a2d8-43ba-88fd-eec82dc78ab3', 'https://trouver-ouvert.fr/lille/sauna-soho-2109426', 'hours updated January 2026'),
      ('3ff482f4-dcbb-43fa-9ea0-cd9b385dd2b7', 'https://camra.org.uk/pubs/hob-in-the-well-kings-lynn-191470', 'listed with current opening hours'),
      ('6045d435-1495-4326-86c1-30916d079570', 'https://locations.armani.com/restaurants-cafes-and-clubs/italy/emporio-armani-ristorante-milano', 'operator lists opening hours'),
      ('8eed1643-b2f0-424f-96d8-2705de5b5279', 'https://sd20.senate.ca.gov/node/502', 'co-organised the June 2026 pride'),
      ('88081ba8-06d4-488c-b0fd-596a1dcd5873', 'https://billypenn.com/2026/03/19/philly-unique-thrift-stores-secondhand-vintage-shops/', 'hours listed March 2026'),
      ('df96ea22-0672-4cd5-a85d-925163402196', 'https://litquake2026.sched.com/list/descriptions/venue/City+Lights/261+Columbus+Ave%2C+San+Francisco', 'events October and November 2026'),
      ('5d449b06-c1ea-47cd-9226-eaf23e0c6ba1', 'https://www.ronniesawesomelist.com/ronnies-awesome-list/kpix', 'co-hosted a May 2026 reception'),
      ('9a470d79-a06b-43fb-b99c-60f0d950b01c', 'https://aveda.edu/locations/location/tallahassee-fl', 'operator lists the campus')
    ) x(id, source, note)
    join public.venues v on v.id = x.id
   where v.duplicate_of_id is null and v.closure_status = 'presumed_closed'
  on conflict (source_slug, source_entity_id) do nothing;

  -- One UPDATE per venue: a second update of the same row in a transaction makes
  -- Postgres re-check its foreign keys. Closing had taken City Lights and
  -- Giovanni's Room out of the search index; both have real descriptions.
  update public.venues v
     set closure_status = 'open', needs_attention = false, updated_at = now(),
         website = case
           when v.id = '88081ba8-06d4-488c-b0fd-596a1dcd5873'
                and v.website = 'http://www.phillyaidsthriftatgiovannisroom.com' then 'https://queerbooks.com/'
           when v.website like '%"' then rtrim(v.website, '"')
           else v.website end,
         url_status = case
           when v.website = 'http://www.phillyaidsthriftatgiovannisroom.com' or v.website like '%"' then null
           else v.url_status end,
         seo_indexable = v.seo_indexable
           or v.id in ('df96ea22-0672-4cd5-a85d-925163402196', '88081ba8-06d4-488c-b0fd-596a1dcd5873')
    from public.venue_sources s
   where s.source_slug = 'web-check-2026-12' and s.venue_id = v.id
     and v.duplicate_of_id is null and v.closure_status = 'presumed_closed';

  -- The Canvas Bar: the link was stored with a trailing quote, so its check failed.
  update public.venues
     set website = rtrim(website, '"'), url_status = null, closure_status = 'unknown', updated_at = now()
   where id = 'f7cb97b8-1f37-4580-a1b3-e914e6e17d92' and duplicate_of_id is null
     and website like '%"' and closure_status = 'presumed_closed';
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
   where id in ('a16f2f14-9db6-4d70-a98b-c925099da56f',
                'b4917314-0fca-467d-a8f8-40096c6510d7',
                'd2bbe672-bae1-4a5d-9882-371612114fd2',
                '05955826-fd4b-4c6a-9c73-1ab947cea82f',
                'c0396ca9-d2ad-4982-b26a-1061d1198f81',
                '270e62f7-a2b2-46c9-95f6-c11bb889c39c',
                '9eb89f5a-5510-438b-af01-6b7611c82cc5',
                '30eb3e80-180f-4c64-bbdd-d0d9db7c050a',
                'f47784dc-20f8-4add-b1b6-f641325227b2',
                '7e3f724a-2ae1-45ad-a3b3-a338974fcb17',
                'e7c5248c-d0de-459d-8f1b-0926217eeddd',
                'b637ec59-ca3a-4332-a5e8-18a5c08c73da',
                '334cce8e-6aad-4fbc-b150-497552794bd1',
                '9b1589d5-f821-44a1-ae01-9343d8691543',
                '6c89b474-e9e9-4dd7-83ea-1e510acfd96e',
                '7e321201-fcc4-4f69-9938-379e60ac1dc3')
     and duplicate_of_id is null and closure_status in ('permanently_closed', 'renamed', 'relocated')
     and (closed_at is null or seo_indexable);
  if v_bad <> 0 then
    raise exception 'P2 failed: % closed venue(s) without closed_at or still indexable', v_bad;
  end if;
end
$verify$;
