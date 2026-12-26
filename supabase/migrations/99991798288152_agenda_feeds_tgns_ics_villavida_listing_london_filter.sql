-- Agenda feeds added by 99991798214900: first-run fixes for three of them.
--
-- tgns-agenda: the LLM read of the agenda page staged 10 events and the
--   validator rejected all 10 (E_NO_LOCATION): the page prints the place after
--   the time ("Villa Bernau, Wabern") and the model dropped it, and the feed
--   has no default city because the groups meet in several towns. The site runs
--   WordPress Events Manager, whose iCalendar feed (/de/events.ics, 13 events
--   on 2026-12-26) carries a full LOCATION per event ("Villa Bernau,
--   Seftigenstrasse 243, Wabern, Schweiz"). The feed now reads that. Its
--   SUMMARY appends venue and date ("Trans-Inter-Treffen Bern - Villa Bernau -
--   20 Jan. 27 18:30"); the new title_strip_pattern option (source-agenda-feeds)
--   removes that suffix. One event has no LOCATION; with no default city it is
--   still rejected rather than guessed.
--
-- villavida: the first run got HTTP 403 from the TEC REST API
--   (/wp-json/tribe/events/v1/events), which had answered the day before;
--   the iCalendar export now answers with a JavaScript challenge page. The
--   list view (/events/list/) still answers our own user agent and embeds each
--   page's 30 events as JSON-LD; ?paged=N pages it, and a page past the end
--   repeats links already seen, which ends the walk. Events are read from the
--   listing JSON-LD only (max_pages 0: no detail page is fetched, they repeat
--   the same events). "Closed for the Holidays" style entries are dropped.
--
-- london-lgbtq-centre: 11 of its 23 entries are "E.H Counselling", individual
--   counselling appointments, not public events. They are excluded from now on,
--   and the 11 already published (no other source) are deleted, the
--   99991793653404 precedent for a feed's non-events.

begin;

update public.event_agenda_feeds
   set adapter = 'ics',
       url = 'https://www.tgns.ch/de/events.ics',
       config = (config - 'max_chunks' - 'hint')
                || '{"default_country":"CH","timezone":"Europe/Zurich","title_strip_pattern":"\\s+-\\s*[^-]*?\\s*-\\s+\\d{1,2}\\.? \\S+ \\d{2}\\s+\\d{1,2}:\\d{2}\\s*$"}'::jsonb,
       last_content_hash = null,
       last_error = null,
       notes = 'Events Manager iCalendar feed; LOCATION carries venue, street and town (13 events on 2026-12-26). Replaced an llm_page read whose events had no place.',
       updated_at = now()
 where slug = 'tgns-agenda';

update public.event_agenda_feeds
   set adapter = 'jsonld_links',
       url = 'https://villavida.at/events/list/',
       config = (config - 'max_pages')
                || '{"link_pattern":"^/event/","page_param":"paged","max_list_pages":20,"listing_events":true,"max_pages":0,"exclude_title_pattern":"^\\s*(closed|geschlossen)\\b"}'::jsonb,
       last_content_hash = null,
       last_error = null,
       notes = 'TEC list view, JSON-LD of 30 events per page, ?paged=N. The TEC REST API and the iCalendar export block robots since 2026-12-26.',
       updated_at = now()
 where slug = 'villavida';

update public.event_agenda_feeds
   set config = config || '{"exclude_title_pattern":"counsel+ing"}'::jsonb,
       notes = 'TEC REST. Individual counselling appointments are excluded (not public events).',
       updated_at = now()
 where slug = 'london-lgbtq-centre';

delete from public.events e
 where e.title ~* 'counsel+ing'
   and exists (select 1 from public.event_sources s
                where s.event_id = e.id and s.source_slug = 'agenda-london-lgbtq-centre')
   and not exists (select 1 from public.event_sources s
                    where s.event_id = e.id and s.source_slug <> 'agenda-london-lgbtq-centre');

update public.ingestion_staging
   set review_status = 'rejected'
 where target_table = 'events'
   and source_name = 'agenda-london-lgbtq-centre'
   and raw_data::text ~* 'counsel+ing'
   and review_status in ('auto', 'pending', 'pending_review');

-- Postconditions assert the end state of rows that exist: CI replays this file
-- on a snapshot that may predate the feeds, where there is nothing to check.
do $verify$
declare
  v_n int;
begin
  select count(*) into v_n from public.event_agenda_feeds
   where slug = 'tgns-agenda'
     and (adapter <> 'ics' or url <> 'https://www.tgns.ch/de/events.ics');
  if v_n <> 0 then raise exception 'tgns-agenda is not reading the iCalendar feed'; end if;

  select count(*) into v_n from public.event_agenda_feeds
   where slug = 'villavida'
     and (adapter <> 'jsonld_links'
          or not coalesce((config->>'listing_events')::boolean, false)
          or config->>'page_param' is distinct from 'paged');
  if v_n <> 0 then raise exception 'villavida is not reading the list view'; end if;

  select count(*) into v_n from public.event_agenda_feeds
   where slug = 'london-lgbtq-centre'
     and config->>'exclude_title_pattern' is distinct from 'counsel+ing';
  if v_n <> 0 then raise exception 'london-lgbtq-centre has no counselling filter'; end if;

  select count(*) into v_n from public.events e
   where e.title ~* 'counsel+ing'
     and exists (select 1 from public.event_sources s
                  where s.event_id = e.id and s.source_slug = 'agenda-london-lgbtq-centre')
     and not exists (select 1 from public.event_sources s
                      where s.event_id = e.id and s.source_slug <> 'agenda-london-lgbtq-centre');
  if v_n <> 0 then raise exception '% counselling appointments are still published', v_n; end if;
end $verify$;

commit;
