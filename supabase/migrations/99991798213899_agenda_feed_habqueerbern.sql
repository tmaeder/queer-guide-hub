-- hab queer bern (habqueerbern.ch) as an agenda feed.
--
-- WordPress + Modern Events Calendar. Its iCalendar export (?mec-ical-feed=1)
-- lists every upcoming occurrence individually (45 on 2026-12-25, Jan 2027 –
-- Mar 2028), recurring series included; the only RRULEs in it are the
-- VTIMEZONE daylight-saving rules. Venues are community rooms and cafés named
-- on the event, so they are not staged as venues.
--
-- BLOCKED AT REGISTRATION: from the edge runtime the URL answers a 12 KB HTML
-- bot challenge instead of the calendar (2026-12-25), while the database server
-- and a home connection get the iCal file. The feed stays enabled so its
-- last_status/last_error show the block, and it imports on its own once the
-- host lets the edge runtime through.
--
-- Past events are not imported: the feed carries upcoming dates only, and the
-- recurring series are separate posts whose pages show only their next date.

insert into public.event_agenda_feeds (slug, name, url, adapter, config, enabled, notes) values
  ('habqueerbern', 'hab queer bern', 'https://habqueerbern.ch/?mec-ical-feed=1', 'ics',
   '{"default_country":"CH","default_city":"Bern","timezone":"Europe/Zurich"}', true,
   'Modern Events Calendar iCal export; each occurrence is its own VEVENT (45 upcoming on 2026-12-25).')
on conflict (slug) do nothing;
