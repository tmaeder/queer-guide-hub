-- Four more queer agendas from the 2026-12-25 review, and two adapters.
--
-- ONLY QUEER EVENTS. Each source is either queer by definition (Auckland
-- Pride, the München LGBTIQ* community page) or a general calendar read
-- through the publisher's own queer tag AND queer_terms_required, which keeps
-- an event only if its title, description or categories name a queer term:
--   guidle-lgbtq   guidle's "Zielgruppe: LGBTQ+" filter (20 offers on
--                  2026-12-25, one of them a metal concert someone tagged
--                  LGBTQ+ — the term check drops it)
--   paris-lgbt     Que faire à Paris open data, qfap_tags LGBT (22 records)
--
-- Adapters: guidle (portal search API + each event page's JSON-LD) and
-- opendatasoft (records API, one event per listed occurrence).

alter table public.event_agenda_feeds drop constraint if exists event_agenda_feeds_adapter_check;
alter table public.event_agenda_feeds add constraint event_agenda_feeds_adapter_check
  -- Preserve visitberlin, already supported and registered in production before this migration.
  check (adapter in ('tribe','squarespace','ics','jsonld_itemlist','jsonld_links','llm_page','sociablekit','guidle','opendatasoft','visitberlin'));

insert into public.event_agenda_feeds (slug, name, url, adapter, config, enabled, notes) values
  ('guidle-lgbtq', 'guidle – Zielgruppe LGBTQ+', 'https://www.guidle.com/de/suche#filters=L279289161:-120231664298894', 'guidle',
   '{"guidle_filter":"L279289161:-120231664298894","queer_terms_required":true,"default_country":"CH","timezone":"Europe/Zurich","max_pages":5}', true,
   'guidle portal API, LGBTQ+ target group; also feeds MySwitzerland and regional tourism.'),
  ('paris-lgbt', 'Que faire à Paris – LGBT', 'https://opendata.paris.fr/api/explore/v2.1/catalog/datasets/que-faire-a-paris-/records', 'opendatasoft',
   '{"ods_where":"qfap_tags like \"%LGBT%\"","queer_terms_required":true,"default_country":"FR","default_city":"Paris","timezone":"Europe/Paris"}', true,
   'City of Paris open data, the city''s own LGBT tag.'),
  ('muenchen-lgbtiq', 'Stadt München – LGBTIQ* Termine', 'https://stadt.muenchen.de/infos/kgl-termine-veranstaltungen-community.html', 'llm_page',
   '{"default_country":"DE","default_city":"München","timezone":"Europe/Berlin","plain":true,"max_chunks":6,"hint":"Each entry lists Zeit, Ort, Eintritt and Veranstalter*in. Include an entry ONLY if its own text shows it is queer: a queer or LGBTIQ* organiser, a queer audience, or a queer subject. Leave out general events that merely donate to a queer cause, and entries whose dates are still to be announced."}', true,
   'City LGBTIQ* coordination office community calendar, HTML list.'),
  ('auckland-pride', 'Auckland Pride Festival', 'https://aucklandpride.ssboxoffice.com/events/', 'llm_page',
   '{"default_country":"NZ","default_city":"Auckland","timezone":"Pacific/Auckland","plain":true,"max_chunks":4}', true,
   'Festival programme on the ticketing site (February); empty between festivals.')
on conflict (slug) do nothing;
