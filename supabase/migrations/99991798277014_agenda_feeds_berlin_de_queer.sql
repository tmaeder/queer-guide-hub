-- berlin.de "Queer Berlin: Termine & Events", from the 2026-12-25 review of
-- queer event agendas: the city portal's curated list of Berlin's queer
-- highlights (CSD, Stadtfest, Sticks & Stones, markets, festivals). The page
-- names each with a date or "Termin noch nicht bekannt"; the LLM page reader
-- takes the dated ones and skips the rest, so entries that gain a date later
-- arrive on a later run. Everything listed is queer by the page's own scope.

insert into public.event_agenda_feeds (slug, name, url, adapter, config, enabled, notes) values
  ('berlin-de-queer', 'berlin.de Queer Berlin', 'https://www.berlin.de/kultur-und-tickets/queer/events/', 'llm_page',
   jsonb_build_object('plain', true, 'default_country', 'DE', 'default_city', 'Berlin', 'timezone', 'Europe/Berlin', 'max_chunks', 2,
     'hint', 'This is the city portal''s list of queer Berlin highlights. Take only entries with an explicit date; skip "Termin noch nicht bekannt". A date range is one event from its first to its last day. Ignore the "Das könnte Sie auch interessieren" links and the site navigation.'),
   true, 'City portal''s curated queer highlights; LLM page reader, dated entries only.')
on conflict (slug) do nothing;
