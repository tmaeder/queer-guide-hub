-- Eventbrite's public search for "queer" in Berlin, Wien and Zürich, from the
-- 2026-12-25 review of queer event agendas. Eventbrite removed event search
-- from its API (source-eventbrite is retired for that reason), but the search
-- pages, allowed by its robots.txt, publish a JSON-LD ItemList of Events whose
-- detail pages carry the exact times. The search is fuzzy (Berlin returns
-- 2,670 results, NYE parties and pop nights among them), so only the first
-- five pages are read and each event must be queer by its own text.

insert into public.event_agenda_feeds (slug, name, url, adapter, config, enabled, notes) values
  ('eventbrite-queer-berlin', 'Eventbrite "queer" Berlin', 'https://www.eventbrite.com/d/germany--berlin/queer/', 'jsonld_itemlist',
   '{"default_country":"DE","default_city":"Berlin","timezone":"Europe/Berlin","page_param":"page","max_list_pages":5,"queer_terms_required":true}', true,
   'Eventbrite search pages (JSON-LD ItemList) + detail pages; queer by own text.'),
  ('eventbrite-queer-wien', 'Eventbrite "queer" Wien', 'https://www.eventbrite.com/d/austria--vienna/queer/', 'jsonld_itemlist',
   '{"default_country":"AT","default_city":"Wien","timezone":"Europe/Vienna","page_param":"page","max_list_pages":5,"queer_terms_required":true}', true,
   'Eventbrite search pages (JSON-LD ItemList) + detail pages; queer by own text.'),
  ('eventbrite-queer-zuerich', 'Eventbrite "queer" Zürich', 'https://www.eventbrite.com/d/switzerland--zurich/queer/', 'jsonld_itemlist',
   '{"default_country":"CH","default_city":"Zürich","timezone":"Europe/Zurich","page_param":"page","max_list_pages":5,"queer_terms_required":true}', true,
   'Eventbrite search pages (JSON-LD ItemList) + detail pages; queer by own text.')
on conflict (slug) do nothing;
