-- Basel agenda feeds, from Basel Tourismus' LGBTQIA+ guide
-- (basel.com/en/visit-basel/experience-basel/lgbtqia-guide).
--
-- That page names organisers rather than dates, so each one that publishes
-- dates is read where it publishes them:
--   habs-basel        habs Queer Basel, The Events Calendar (142 upcoming on
--                     2026-12-25: ZischBar, discussion groups, apéros).
--                     BLOCKED AT REGISTRATION: answers 403 to the edge runtime
--                     while the same request succeeds elsewhere (an IP rule,
--                     not the user agent). Enabled so last_error shows it.
--   anyway-basel      queer youth group, The Events Calendar
--   kultkino-pinkfriday  queer film night at kult.kino camera, last Friday of
--                     the month; the tag page lists the upcoming screenings
--   queerplanet-basel house parties, next party named on the home page
--   basel-tickt-bunt  Basel Pride Walk (26 Jun 2027). The programme items under
--                     it link to a page that 404s and carry 2026 ticket labels,
--                     so only the Walk is taken.
-- Left out: Lust*streifen (7-10 Oct 2027; the site renders in JavaScript and
-- has no readable text), Feministischer Salon (bot challenge, 403), gaybasel.org (its own
-- source-gaybasel function), MySwitzerland (its event calendar is guidle,
-- already a feed).

insert into public.event_agenda_feeds (slug, name, url, adapter, config, enabled, notes) values
  ('habs-basel', 'habs Queer Basel', 'https://habs.ch/events/', 'tribe',
   '{"default_country":"CH","default_city":"Basel","timezone":"Europe/Zurich","max_pages":10,"stage_venues":false}', true,
   'The Events Calendar REST API.'),
  ('anyway-basel', 'anyway Basel', 'https://www.anyway-basel.ch/events/', 'tribe',
   '{"default_country":"CH","default_city":"Basel","timezone":"Europe/Zurich","max_pages":2,"stage_venues":false}', true,
   'Queer youth group; The Events Calendar REST API.'),
  ('kultkino-pinkfriday', 'pink.friday (kult.kino)', 'https://www.kultkino.ch/tag/pinkfriday/', 'llm_page',
   '{"default_country":"CH","default_city":"Basel","timezone":"Europe/Zurich","plain":true,"max_chunks":3,"hint":"Queer film night at kult.kino camera, Rebgasse 1, Basel, on the last Friday of the month. Each entry is a screening with a film title and date. Skip past dates."}', true,
   'Queer film series; tag page lists the screenings.'),
  ('queerplanet-basel', 'QueerPlanet Basel', 'https://www.queerplanet.ch/', 'llm_page',
   '{"default_country":"CH","default_city":"Basel","timezone":"Europe/Zurich","plain":true,"max_chunks":2,"hint":"LGBT house parties in Basel clubs. Return each named party with its date and club. Skip past parties."}', true,
   'Party label; next party on the home page.'),
  ('basel-tickt-bunt', 'Basel tickt bunt (Basel Pride)', 'https://baselticktbunt.ch/en/basel-pride-en/', 'llm_page',
   '{"default_country":"CH","default_city":"Basel","timezone":"Europe/Zurich","plain":true,"max_chunks":3,"hint":"Basel Pride. Return only the Pride Walk with the date the page gives for it. The programme items listed below it (drag brunch, talk, party) carry no date or place of their own on this page; skip them."}', true,
   'Annual Pride and its programme.')
on conflict (slug) do nothing;
