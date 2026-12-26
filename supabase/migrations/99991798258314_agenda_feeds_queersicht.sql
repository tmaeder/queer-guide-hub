-- Queersicht, Bern's LGBTIAQ+ film festival (queersicht.ch), from the
-- 2026-12-25 review of queer event agendas. Webflow site, no feed or
-- JSON-LD. The programme page lists every screening and side event as
-- "<weekday> <time> <venue> <title>" with no date: only the day list at the
-- top ("Do 5.11") ties weekdays to dates, and the page is long enough to
-- need several LLM chunks, most of which never see that list. So the hint
-- carries the edition's weekday-to-date map, and the feed ships DISABLED
-- after importing the 2026 edition: before each new edition, replace the
-- map in config.hint and enable it.

insert into public.event_agenda_feeds (slug, name, url, adapter, config, enabled, notes) values
  ('queersicht', 'Queersicht Filmfestival Bern', 'https://queersicht.ch/de/programm', 'llm_page',
   jsonb_build_object(
     'default_country', 'CH', 'default_city', 'Bern', 'timezone', 'Europe/Zurich',
     'plain', true, 'include_past', true, 'chunk_chars', 3500, 'max_chunks', 8,
     'hint', 'Queersicht is an LGBTIAQ+ film festival in Bern. Each programme entry is "<weekday> <time> <venue> <title>". Dates for this edition: Donnerstag = 2026-11-05, Freitag = 2026-11-06, Samstag = 2026-11-07, Sonntag = 2026-11-08, Montag = 2026-11-09, Dienstag = 2026-11-10, Mittwoch = 2026-11-11. One event per entry; the title is the film or event title as printed. Ignore anything without a weekday and a time. Venue addresses, all in Bern: Kino ABC (CineABC) Moserstrasse 24 3014; Kino REX Schwanengasse 9 3011; Kellerkino Kramgasse 26 3011; Cinématte Wasserwerkgasse 7 3000; Kino in der Reitschule Neubrückstrasse 8 3011; Kino Lichtspiel Sandrainstrasse 3 3007; Queerfeministischer Raum (Reitschule) Schützenmattstrasse 9 3012; Dachstock (Reitschule) Neubrückstrasse 8 3012; Progr kleine Bühne Waisenhausplatz 30 3011.'
   ), false,
   'Programme page read by the LLM. The hint holds the 2026 weekday-to-date map: update it for each edition, then enable.')
on conflict (slug) do nothing;
