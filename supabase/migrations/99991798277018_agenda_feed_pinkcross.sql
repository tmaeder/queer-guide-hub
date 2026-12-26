-- Pink Cross (pinkcross.ch) as an agenda feed.
--
-- The agenda is a list of news-style posts with the date written into the
-- title ("17. Oktober 2026: LGBTIQ Conference") and no structured data, so it
-- is read by the llm_page adapter, which asks the model only when the page
-- text changes. On 2026-12-25 nothing on it was upcoming (newest 9 Oct 2026);
-- the feed exists so future events arrive without anyone checking.

insert into public.event_agenda_feeds (slug, name, url, adapter, config, enabled, notes) values
  ('pinkcross', 'Pink Cross', 'https://www.pinkcross.ch/de/aktuelles/agenda', 'llm_page',
   '{"default_country":"CH","timezone":"Europe/Zurich","plain":true,"max_chunks":3,"hint":"Entries are news posts whose title starts with the date. Skip media releases and entries without a date."}', true,
   'News-style agenda posts with the date in the title, no structured data.')
on conflict (slug) do nothing;
