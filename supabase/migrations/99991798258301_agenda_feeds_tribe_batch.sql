-- Six calendars on WordPress The Events Calendar, from the 2026-12-25 review
-- of queer event agendas. All carry their own REST API, so each is one row.
--
--   interpride     worldwide pride dates      198 events (0 upcoming yet)
--   dublin-pride   Dublin Pride festival      107
--   epoa           European pride calendar     74
--   arcigay        Italian national LGBT org   69
--   ket-brussels   Brussels queer magazine     60
--   now-toronto    city listings, ONLY its "slgbtq" category (438 of 13,927);
--                  tribe_categories passes the API's own category filter.
--
-- None had upcoming events on 2026-12-25 except NOW Toronto (3): most are
-- seasonal. The archive is imported once with a config_override run.

insert into public.event_agenda_feeds (slug, name, url, adapter, config, enabled, notes) values
  ('interpride', 'InterPride events', 'https://www.interpride.org/events/', 'tribe',
   '{"max_pages":10}', true, 'TEC REST API; pride dates worldwide, each event carries its own venue/country.'),
  ('dublin-pride', 'Dublin Pride', 'https://dublinpride.ie/events/', 'tribe',
   '{"default_country":"IE","default_city":"Dublin","timezone":"Europe/Dublin","max_pages":10}', true, 'TEC REST API; festival programme (late June).'),
  ('epoa', 'EPOA events calendar', 'https://epoa.eu/events/', 'tribe',
   '{"max_pages":10}', true, 'TEC REST API; European pride calendar.'),
  ('arcigay', 'Arcigay eventi', 'https://www.arcigay.it/eventi/', 'tribe',
   '{"default_country":"IT","timezone":"Europe/Rome","max_pages":10}', true, 'TEC REST API; national LGBT association, local committees.'),
  ('ket-brussels', 'KET Brussels agenda', 'https://ket.brussels/agenda/', 'tribe',
   '{"default_country":"BE","default_city":"Brussels","timezone":"Europe/Brussels","max_pages":10}', true, 'TEC REST API; queer city magazine.'),
  ('now-toronto-slgbtq', 'NOW Toronto 2SLGBTQ+ events', 'https://nowtoronto.com/events/', 'tribe',
   '{"default_country":"CA","default_city":"Toronto","timezone":"America/Toronto","tribe_categories":"slgbtq","max_pages":20}', true,
   'TEC REST API filtered to the slgbtq category; the rest of the calendar is general city listings.')
on conflict (slug) do nothing;
