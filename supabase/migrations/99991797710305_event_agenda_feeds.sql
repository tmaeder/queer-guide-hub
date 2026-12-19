-- ============================================================================
-- Event agenda feeds: one registry-driven importer for 15 small queer
-- event calendars (2026-12-19).
--
-- public.event_agenda_feeds is the registry: one row per calendar, naming an
-- adapter of source-agenda-feeds (tribe | squarespace | ics | jsonld_itemlist
-- | llm_page, see _shared/agenda-feeds.ts). Adding a calendar on a known
-- platform is an INSERT here, not a new edge function.
--
-- ONE automation, ev_fill_agenda_feeds, fires hourly. Each run works the feeds
-- whose last_run_at is oldest and older than min_interval_hours, inside a time
-- budget, so every feed is visited about once a day and a slow site cannot
-- starve the rest. Per-feed outcome lands on the feed row (last_status,
-- last_error, last_event_count): a calendar behind a bot wall reads `error`,
-- never as an empty, healthy one.
--
-- NO DUPLICATES:
--   * identity inside a feed is the platform's own id (tribe post id,
--     Squarespace item id, ICS UID+instance, detail URL); the llm_page adapter
--     keys on normalised title + local date and only re-asks the model when
--     the page text changed (last_content_hash);
--   * staging is written in refresh mode, so a known id updates its row;
--   * rows still pass pipeline-deduplicate and the nightly dedup sweep, which
--     merge one event listed by two calendars;
--   * calendars that already have a dedicated importer are NOT added here:
--     eventfrog.ch (ev_fill_eventfrog), queer-kalender.nl
--     (ev_fill_queer_kalender) and gayout.com (source-gayout; its rows are
--     paused by their own registry and that is a separate decision).
--
-- zaimki.pl/kalendarz is registered DISABLED on purpose: it is a calendar of
-- awareness days (AIDS awareness month, visibility days), which this platform
-- models as observances, not as events with a place.
-- ============================================================================

create table if not exists public.event_agenda_feeds (
  slug               text primary key check (slug ~ '^[a-z0-9][a-z0-9-]{1,60}$'),
  name               text not null,
  url                text not null check (url ~ '^https?://'),
  adapter            text not null check (adapter in ('tribe','squarespace','ics','jsonld_itemlist','llm_page')),
  config             jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object'),
  enabled            boolean not null default true,
  min_interval_hours integer not null default 20 check (min_interval_hours between 1 and 720),
  notes              text,
  last_run_at        timestamptz,
  last_success_at    timestamptz,
  last_status        text,
  last_error         text,
  last_event_count   integer,
  last_content_hash  text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

comment on table public.event_agenda_feeds is
  'Registry of small event calendars imported by source-agenda-feeds (one row per calendar, adapter + config). Kill switch per calendar = enabled=false.';

alter table public.event_agenda_feeds enable row level security;
revoke all on public.event_agenda_feeds from anon, authenticated;
grant all on public.event_agenda_feeds to service_role;

drop policy if exists event_agenda_feeds_admin_all on public.event_agenda_feeds;
create policy event_agenda_feeds_admin_all on public.event_agenda_feeds
  for all to authenticated
  using (public.has_role_jwt('admin'))
  with check (public.has_role_jwt('admin'));
grant select, insert, update, delete on public.event_agenda_feeds to authenticated;

insert into public.event_agenda_feeds (slug, name, url, adapter, config, enabled, notes) values
  ('zurich-pride-festival', 'Zurich Pride Festival', 'https://zurichpridefestival.ch/event-kalender/', 'tribe',
   '{"default_country":"CH","default_city":"Zürich","timezone":"Europe/Zurich","max_pages":10}', true,
   'WordPress The Events Calendar REST API. Empty outside festival season (measured 2026-12-19: 0 upcoming).'),
  ('360-ch', '360° agenda LGBTQ', 'https://360.ch/agenda-lgbtq/', 'tribe',
   '{"default_country":"CH","timezone":"Europe/Zurich","stage_venues":true,"max_pages":40}', true,
   'TEC REST API, 1,046 upcoming events / 21 pages on 2026-12-19. Venue records (/lieu/) carry street, city and canton, so venues are staged too.'),
  ('quack-linz', 'Queere Events in Linz (QuacK, JKU)', 'https://calendar.google.com/calendar/ical/31bd50cd3ae1c26be1669c4ae7cf85612be3fef9259ee07d50128a3944848368%40group.calendar.google.com/public/basic.ics', 'ics',
   '{"default_country":"AT","default_city":"Linz","timezone":"Europe/Vienna"}', true,
   'Public Google Calendar, read as iCalendar. RRULEs expanded by _shared/ics-parse.ts.'),
  ('queer-social-club-portland', 'Queer Social Club Portland', 'https://queersocialclub.com/events-portland', 'squarespace',
   '{"default_country":"US","default_city":"Portland","timezone":"America/Los_Angeles"}', true,
   'Squarespace events collection, ?format=json (174 upcoming on 2026-12-19). Venues are ordinary cafés and bars, so they stay venue_name on the event and are not staged as venues.'),
  ('queer-social-club-seattle', 'Queer Social Club Seattle', 'https://queersocialclub.com/events-seattle', 'squarespace',
   '{"default_country":"US","default_city":"Seattle","timezone":"America/Los_Angeles"}', true,
   'Squarespace events collection, ?format=json (54 upcoming on 2026-12-19).'),
  ('justboys-pride-calendar', 'justboys Pride- und CSD-Termine', 'https://www.justboys.at/events', 'jsonld_itemlist',
   '{"timezone":"Europe/Vienna","max_pages":150}', true,
   'Listing carries a JSON-LD ItemList (77 urls); each detail page carries a schema.org Event with date and place.'),
  ('qmeet-nl', 'qMeet NL events', 'https://www.qmeet.nl/events/', 'llm_page',
   '{"default_country":"NL","timezone":"Europe/Amsterdam","max_chunks":8}', true,
   'Server-rendered list (242 events), no structured data.'),
  ('visit-brussels-lgbtqia', 'Visit Brussels LGBTQIA+ calendar', 'https://www.visit.brussels/en/visitors/what-to-do/lgbtqia/the-events', 'llm_page',
   '{"default_country":"BE","default_city":"Brussels","timezone":"Europe/Brussels","max_chunks":8}', true,
   'Server-rendered, no structured data.'),
  ('queerofficers', 'QueerOfficers Switzerland Kalender', 'https://queerofficers.ch/verein/kalender', 'llm_page',
   '{"default_country":"CH","timezone":"Europe/Zurich","max_chunks":2,"hint":"Skip internal association business: board meetings (Vorstandsitzung) and general assemblies (GV)."}', true,
   'Association calendar; internal board meetings are skipped by the extraction hint.'),
  ('gayagenda-ch', 'GayAGENDA.ch', 'https://www.gayagenda.ch/de/agenda.php?c1=1&c2=1&c3=1&c4=1&c5=1&c6=1&c0=1&clat=46.9015&clng=8.1808&radius=1&x=42&y=48', 'llm_page',
   '{"default_country":"CH","timezone":"Europe/Zurich","max_chunks":3,"hint":"Skip phone counselling lines and other entries that are not events at a place."}', true,
   'PHP listing, no structured data.'),
  ('queerconnect-kc', 'Queer Connect KC community calendar', 'https://www.queerconnect.org/queercalendar', 'llm_page',
   '{"default_country":"US","default_city":"Kansas City","timezone":"America/Chicago","render":true,"max_chunks":4}', true,
   'Wix Events widget, rendered client-side.'),
  ('voqueer', 'VoQueer agenda', 'https://voqueer.ch/agenda/', 'llm_page',
   '{"default_country":"CH","timezone":"Europe/Zurich","firecrawl":true,"max_chunks":4}', true,
   'Answers 403 to direct clients (Cloudflare); read through Firecrawl.'),
  ('bern-lgbt', 'bern.lgbt agenda', 'https://bern.lgbt/agenda/', 'llm_page',
   '{"default_country":"CH","default_city":"Bern","timezone":"Europe/Zurich","firecrawl":true,"max_chunks":4}', true,
   'Bot challenge page for direct clients; read through Firecrawl.'),
  ('lgbtgreat-events', 'LGBT Great events', 'https://www.lgbtgreat.com/events', 'llm_page',
   '{"date_only":true,"firecrawl":true,"max_chunks":4}', true,
   'Bot challenge page for direct clients; read through Firecrawl. Multi-country, so dates only.'),
  ('agendalgbt', 'Agenda LGBT', 'https://agendalgbt.com/en', 'llm_page',
   '{"default_country":"FR","timezone":"Europe/Paris","firecrawl":true,"max_chunks":8}', true,
   'Vercel security checkpoint for direct clients; read through Firecrawl.'),
  ('misterbandb-gay-pride', 'MisterB&B gay pride calendar', 'https://www.misterbandb.com/gay-pride', 'llm_page',
   '{"date_only":true,"firecrawl":true,"max_chunks":8,"tags":["pride"],"hint":"Only pride events (parades, festivals) with a date."}', true,
   'Cloudflare 403 for direct clients; read through Firecrawl. Worldwide list, so dates only.'),
  ('zaimki-kalendarz', 'Zaimki.pl Queerowy Kalendarz', 'https://zaimki.pl/kalendarz', 'llm_page',
   '{"default_country":"PL","timezone":"Europe/Warsaw"}', false,
   'DISABLED on purpose: awareness days, not events at a place. Belongs to observances.')
on conflict (slug) do update
  set name = excluded.name, url = excluded.url, adapter = excluded.adapter,
      config = excluded.config, notes = excluded.notes, updated_at = now();

-- ----------------------------------------------------------------------------
-- Registry of record + cron. The plain net.http_post form; the job-runtime
-- adoption below derives body and timeout from it.
-- ----------------------------------------------------------------------------
insert into public.admin_automations (slug, name, description, managed_by, enabled, trigger, conditions, action, schedule)
values (
  'ev_fill_agenda_feeds',
  'Fill events from the agenda feed registry',
  'Hourly at :23: source-agenda-feeds works the calendars in public.event_agenda_feeds whose last run is oldest and older than min_interval_hours (default 20 h), within a 300 s budget. Per-feed status lives on the feed row. Kill switch for one calendar = event_agenda_feeds.enabled=false; for all = disable this row.',
  'system', true, '{"type":"schedule"}'::jsonb, '[]'::jsonb,
  jsonb_build_object('type','cron','jobname','ev-fill-agenda-feeds','command',
$cmd$
  SELECT net.http_post(
    url := 'https://xqeacpakadqfxjxjcewc.supabase.co/functions/v1/source-agenda-feeds',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='legacy_anon_key'),
      'x-internal-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='internal_invoke_secret')
    ),
    body := '{"budget_ms":300000}'::jsonb,
    timeout_milliseconds := 400000
  );
$cmd$),
  '23 * * * *'
)
on conflict (slug) do update
  set name = excluded.name, description = excluded.description, schedule = excluded.schedule;

do $$
begin
  perform cron.unschedule('ev-fill-agenda-feeds');
exception when others then null;
end $$;

select cron.schedule(a.action->>'jobname', a.schedule, a.action->>'command')
from public.admin_automations a
where a.slug = 'ev_fill_agenda_feeds' and a.enabled and not (a.action ? 'job');

insert into public.ingestion_sources (name, slug, source_type, target_table, edge_function, is_enabled, requires_api_key, schedule)
values ('Agenda feeds (registry)', 'agenda-feeds', 'scraper', 'events', 'source-agenda-feeds', true, false, '23 * * * *')
on conflict (slug) do update
  set name = excluded.name, edge_function = excluded.edge_function, schedule = excluded.schedule, updated_at = now();

-- Move it onto the job runtime like the other ev_fill_* sources, so the run
-- row records the function's real answer instead of a pg_net reconstruction.
do $adopt$
declare v_out text;
begin
  if exists (select 1 from public.admin_automations where slug = 'ev_fill_agenda_feeds' and not (action ? 'job')) then
    v_out := public.job_runtime_adopt_invoke_automation('ev_fill_agenda_feeds', 'source-agenda-feeds');
    raise notice 'ev_fill_agenda_feeds -> %', v_out;
  end if;
end
$adopt$;

-- ----------------------------------------------------------------------------
-- Postconditions over END STATE.
-- ----------------------------------------------------------------------------
do $verify$
declare v_n int;
begin
  select count(*) into v_n from public.event_agenda_feeds where enabled;
  if v_n < 15 then
    raise exception 'P1 failed: expected >= 15 enabled agenda feeds, found %', v_n;
  end if;

  if not exists (
    select 1 from public.admin_automations a
    join cron.job j on j.jobname = a.action->>'jobname' and j.active
    where a.slug = 'ev_fill_agenda_feeds' and a.enabled and j.command = a.action->>'command'
  ) then
    raise exception 'P2 failed: ev_fill_agenda_feeds is not scheduled with its registry command';
  end if;

  if exists (
    select 1 from public.admin_automations
    where slug = 'ev_fill_agenda_feeds'
      and coalesce(action->'job'->>'function', 'source-agenda-feeds') <> 'source-agenda-feeds'
  ) then
    raise exception 'P3 failed: ev_fill_agenda_feeds points at the wrong function';
  end if;

  -- P4: no feed duplicates a dedicated importer.
  if exists (
    select 1 from public.event_agenda_feeds
    where url ~* '(eventfrog\.ch|queer-kalender\.nl|gayout\.com)'
  ) then
    raise exception 'P4 failed: a calendar with its own importer is registered as an agenda feed';
  end if;
end
$verify$;
