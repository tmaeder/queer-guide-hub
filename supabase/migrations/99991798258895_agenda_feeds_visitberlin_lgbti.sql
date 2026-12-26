-- visitBerlin's LGBTI events listing, from the 2026-12-25 review of queer
-- event agendas, on a new 'visitberlin' adapter.
--
-- Why not the existing ones: the detail pages' Event JSON-LD collapses a
-- recurring event into one span from its first to its last date (Gayhane:
-- March to December), and the LLM page reader shifted dates and venues by
-- one card on this layout (BOOM BOOM ROOM got the previous card's date and
-- venue). Each listing card carries its next date as an ISO datetime with
-- offset, so the adapter reads the cards directly. Paid placements
-- ("Anzeige") and exhibitions ("Ausstellungen", listed under today's date
-- every day) are skipped. Drupal pager, zero-based.

alter table public.event_agenda_feeds drop constraint if exists event_agenda_feeds_adapter_check;
alter table public.event_agenda_feeds add constraint event_agenda_feeds_adapter_check
  check (adapter = any (array['tribe', 'squarespace', 'ics', 'jsonld_itemlist', 'jsonld_links', 'llm_page',
                              'sociablekit', 'guidle', 'opendatasoft', 'visitberlin']));

insert into public.event_agenda_feeds (slug, name, url, adapter, config, enabled, notes) values
  ('visitberlin-lgbti', 'visitBerlin LGBTI events', 'https://www.visitberlin.de/de/events-lgbti-berlin', 'visitberlin',
   '{"default_country":"DE","default_city":"Berlin","timezone":"Europe/Berlin","max_list_pages":6}', true,
   'Drupal listing cards (next date per event); ads and exhibitions skipped.')
on conflict (slug) do update
  set adapter = excluded.adapter, config = excluded.config, enabled = excluded.enabled, notes = excluded.notes;
