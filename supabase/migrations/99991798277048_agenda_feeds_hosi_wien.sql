-- HOSI Wien (hosiwien.at), Vienna's LGBTIQ association, from the 2026-12-25
-- review of queer event agendas. Its calendar page links one .ics file per
-- event series (weekly RRULEs with EXDATEs), with no combined feed and no
-- LOCATION in the files; every event is at its community centre, Das Gugg.
-- The files' UIDs change on every request, so the event key is the link plus
-- the occurrence date. "Büro Winterpause" (office closure) is not an event.

insert into public.event_agenda_feeds (slug, name, url, adapter, config, enabled, notes) values
  ('hosi-wien', 'HOSI Wien Kalender', 'https://hosiwien.at/events', 'ics',
   jsonb_build_object('ics_link_pattern', '^/actions/calendar-module/calendar$',
     'default_country', 'AT', 'default_city', 'Wien', 'timezone', 'Europe/Vienna',
     'default_venue', 'Das Gugg', 'default_address', 'Heumühlgasse 14/1', 'default_postal_code', '1040',
     'exclude_title_pattern', '^Büro'),
   true, 'Calendar page with one .ics per event series; all at Das Gugg.')
on conflict (slug) do nothing;
