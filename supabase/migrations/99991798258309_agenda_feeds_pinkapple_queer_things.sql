-- Pink Apple (pinkapple.ch), the queer film festival, from the 2026-12-25
-- review of queer event agendas. Its site is a SPA, and its own API names
-- venues only by id. The monthly "Queer Things" screenings run at Kino
-- Riffraff, whose series page publishes each screening as schema.org
-- ScreeningEvent JSON-LD with the cinema's address, so that page is the feed.
-- Every screening on it is the Pink Apple series, so no queer-terms filter.

insert into public.event_agenda_feeds (slug, name, url, adapter, config, enabled, notes) values
  ('pinkapple-queer-things', 'Pink Apple: Queer Things (Riffraff)',
   'https://www.riffraff-houdini.ch/de-ch/special/queer-things.html', 'jsonld_itemlist',
   '{"default_country":"CH","default_city":"Zürich","timezone":"Europe/Zurich"}', true,
   'Monthly queer film series by Pink Apple at Kino Riffraff; ScreeningEvent JSON-LD inline on the series page.')
on conflict (slug) do nothing;
