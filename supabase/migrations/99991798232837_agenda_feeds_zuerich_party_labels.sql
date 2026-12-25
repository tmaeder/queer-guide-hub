-- Two Zürich party labels as agenda feeds, from Zürich Tourismus' LGBTQ+
-- page (zuerich.com/de/events-nachtleben/clubs/lgbtq-partys-und-events).
--
-- That page is a list of organisers, not of dates; its only dated entries
-- were Zurich Pride (already a feed) and Street Parade (not a queer event).
-- So the organisers it names are read directly where they publish dates:
--   boyahkasha  boyahkasha.ch/events/  WordPress with its REST API closed (401),
--               no event JSON-LD; five upcoming parties on 2026-12-25. The
--               listing has dates only; each party page says 22:00, hence the hint.
--   tanzleila   tanzleila.ch, one page naming the next party and the year's
--               "Party-Fahrplan" at Club Exil.
-- Left out: Angels (angels.ch says the label is on a break after the cancelled
-- Black Party 2025, no dates), Offstream and Kweer (both answer 403),
-- Heaven and Alte Kaserne (venues, no agenda).

insert into public.event_agenda_feeds (slug, name, url, adapter, config, enabled, notes) values
  ('boyahkasha', 'Boyahkasha!', 'https://boyahkasha.ch/events/', 'llm_page',
   '{"default_country":"CH","default_city":"Zürich","timezone":"Europe/Zurich","plain":true,"max_chunks":3,"hint":"Gay party label in Zürich. Each entry is a party with a date and a club (Mascotte, Hive, Club Plaza). The listing shows no times; every party page gives 22:00 as the start, so use 22:00 local. Skip past parties."}', true,
   'Party label; WordPress REST API closed, no event JSON-LD.'),
  ('tanzleila', 'Tanzleila', 'https://www.tanzleila.ch/', 'llm_page',
   '{"default_country":"CH","default_city":"Zürich","timezone":"Europe/Zurich","plain":true,"max_chunks":2,"hint":"Women* party at Club Exil, Hardstrasse 245, Zürich, from 22:00. The page names the next party and a list of the year''s party dates (Party-Fahrplan); return one event per date."}', true,
   'Women* party; next date plus the year''s date list on the home page.')
on conflict (slug) do nothing;
