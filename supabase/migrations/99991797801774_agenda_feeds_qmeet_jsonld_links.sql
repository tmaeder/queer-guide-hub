-- qmeet.nl: read each event's and each place's own JSON-LD.
--
-- The qmeet-nl feed read the events listing as page text and found 0 events
-- on every run: the rendered page came back without the list, and the list
-- is 5 pages anyway (?page=1..5, ~222 event pages, 455 dated events on
-- 2026-12-20, because a film page lists every screening). Every detail page
-- (/in/<city>/<id>/<slug>) publishes a schema.org Event with venue, street,
-- city and coordinates, and every place page (/place/<city>/<slug>, 260 on
-- one listing page) publishes a LocalBusiness with address, coordinates,
-- phone and website.
--
-- The new jsonld_links adapter walks the listing (and its ?page= pages),
-- follows links whose path matches config.link_pattern, and reads each
-- page's JSON-LD: Events always, Places when stage_venues is set. Both feeds
-- stage into ingestion_staging and run through the normal pipeline
-- (validate, dedup, review gate, commit), so a venue qmeet shares with
-- another source is matched by the venue dedup ladder, not added twice.
--
-- qmeet-nl has staged no rows, so changing its adapter changes no source id.
-- The places feed runs weekly: a venue directory changes slowly.

alter table public.event_agenda_feeds drop constraint if exists event_agenda_feeds_adapter_check;
alter table public.event_agenda_feeds add constraint event_agenda_feeds_adapter_check
  check (adapter = any (array['tribe', 'squarespace', 'ics', 'jsonld_itemlist', 'jsonld_links', 'llm_page', 'sociablekit']));

update public.event_agenda_feeds
set adapter = 'jsonld_links',
    url = 'https://www.qmeet.nl/events/',
    config = (config - 'render' - 'max_chunks' - 'plain' - 'firecrawl')
             || '{"link_pattern": "^/in/", "page_param": "page", "max_list_pages": 12, "max_pages": 400}'::jsonb,
    last_content_hash = null,
    notes = 'Listing at /events/?page=1..n; each /in/<city>/<id>/<slug> page publishes a schema.org Event (one per screening date). Read by jsonld_links.',
    updated_at = now()
where slug = 'qmeet-nl';

insert into public.event_agenda_feeds (slug, name, url, adapter, config, enabled, min_interval_hours, notes)
values (
  'qmeet-nl-places',
  'qMeet NL places',
  'https://www.qmeet.nl/places/',
  'jsonld_links',
  '{"link_pattern": "^/place/", "stage_venues": true, "default_country": "NL", "timezone": "Europe/Amsterdam", "max_pages": 400}'::jsonb,
  true,
  168,
  'Venue directory: each /place/<city>/<slug> page publishes a schema.org LocalBusiness with address, coordinates, phone and website. Weekly.'
)
on conflict (slug) do nothing;

do $verify$
declare
  v_n int;
begin
  -- P1: the constraint admits the new adapter.
  select count(*) into v_n from pg_constraint
  where conname = 'event_agenda_feeds_adapter_check'
    and pg_get_constraintdef(oid) like '%jsonld_links%';
  if v_n <> 1 then raise exception 'P1 failed: adapter check does not admit jsonld_links'; end if;

  -- P2: both qmeet feeds exist and read JSON-LD links (soft on how they got
  -- there: a feed someone else already moved is fine).
  select count(*) into v_n from public.event_agenda_feeds
  where slug in ('qmeet-nl', 'qmeet-nl-places')
    and adapter = 'jsonld_links'
    and config ? 'link_pattern';
  if v_n <> 2 then raise exception 'P2 failed: % of 2 qmeet feeds use jsonld_links with a link_pattern', v_n; end if;

  -- P3: only the places feed stages venues.
  select count(*) into v_n from public.event_agenda_feeds
  where slug = 'qmeet-nl-places' and (config->>'stage_venues')::boolean;
  if v_n <> 1 then raise exception 'P3 failed: qmeet-nl-places does not stage venues'; end if;
end
$verify$;
