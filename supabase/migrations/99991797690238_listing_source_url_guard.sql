-- Events, venues and organizations must link to their OWN page, never to the
-- listing site they were scraped from.
--
-- Measured 2026-12-19 (live rows): events.website pointed at gaycities.com
-- 36,731 times, agendaq.fr 16,084, qcal.app 10,568, plus queer-kalender.nl,
-- display-magazin.ch, outxout.com, gayout.com, kompass.lgbt, web.archive.org
-- and others; events.ticket_url held qcal.app 10,745, gay.ch 3,974,
-- siegessaeule.de 2,263. Venues: misterbandb.com 311, display-magazin.ch 303,
-- agendaq.fr 76. Organizations: misterbandb.com 47, display-magazin.ch 22.
-- Personalities: profile_url xhamster.com 5,325, pornhub.com 1,682 (imported-from
-- directory pages). Hotels: misterbandb.com 312. Festivals: gayout.com 25, travelgay.com 5, qcal.app 5.
--
-- Two sanitizers already existed for exactly this (sanitize_website_field,
-- sanitize_event_website_field), each with its own hardcoded list. Neither
-- named any of the sources above, organizations had no sanitizer at all, and
-- events.ticket_url was never checked. This replaces both lists with one
-- registry table and one host-based matcher (the old ILIKE '%domain%' also
-- matched a domain inside a query string).
--
-- Kinds:
--   listing    the site lists other people's events/venues -> removed everywhere
--   booking    a booking platform listing -> a venue's/hotel's booking_url, else removed
--   ticketing  an organizer's own sale page -> allowed on events, removed from
--              venues/organizations (the old venue blocklist held eventbrite)
--
-- Removed values are kept at enrichment_status.listing_url_removed; the scrape
-- source itself stays in *_sources.source_url.
--
-- Existing rows: run_listing_url_sweep() (cron, batched). For agendaq events
-- it first restores the event's own URL from the import payload
-- (raw.data.url, present on 5,597 of 16,421 such events), so those keep a
-- working link instead of none. To block a new listing site later, insert a
-- row here; the sweep cleans what is already stored.

create table if not exists public.listing_source_hosts (
  host text not null check (host = lower(host) and host !~ '^www\.' and host ~ '\.'),
  path_prefix text not null default '',
  kind text not null check (kind in ('listing', 'booking', 'ticketing')),
  reason text not null,
  primary key (host, path_prefix)
);

alter table public.listing_source_hosts enable row level security;
revoke all on public.listing_source_hosts from anon, authenticated;
grant select on public.listing_source_hosts to authenticated;
drop policy if exists listing_source_hosts_admin_read on public.listing_source_hosts;
create policy listing_source_hosts_admin_read on public.listing_source_hosts
  for select to authenticated using (public.has_role_jwt('admin'));

insert into public.listing_source_hosts (host, path_prefix, kind, reason) values
  ('gaycities.com', '', 'listing', 'scraped event/venue guide'),
  ('agendaq.fr', '', 'listing', 'scraped queer agenda'),
  ('qcal.app', '', 'listing', 'scraped community calendar'),
  ('queer-kalender.nl', '', 'listing', 'scraped community calendar'),
  ('display-magazin.ch', '', 'listing', 'scraped magazine agenda'),
  ('outxout.com', '', 'listing', 'scraped event guide'),
  ('gayout.com', '', 'listing', 'scraped event guide'),
  ('kompass.lgbt', '', 'listing', 'directory homepage stamped by the siegessaeule import'),
  ('siegessaeule.de', '', 'listing', 'scraped magazine agenda'),
  ('gay.ch', '', 'listing', 'scraped party listing'),
  ('may17.org', '', 'listing', 'IDAHOBIT event map'),
  ('patroc.com', '', 'listing', 'scraped gay guide'),
  ('travelgay.com', '', 'listing', 'scraped gay guide'),
  ('web.archive.org', '', 'listing', 'archived copy of a scraped listing page'),
  ('gaytravel4u.com', '', 'listing', 'scraped gay guide'),
  ('gaytravel4u.de', '', 'listing', 'scraped gay guide'),
  ('spartacus.gayguide.travel', '', 'listing', 'scraped gay guide'),
  ('wikipedia.org', '', 'listing', 'encyclopedia article, not the entity''s site'),
  ('wikidata.org', '', 'listing', 'encyclopedia item'),
  ('wikimedia.org', '', 'listing', 'encyclopedia media'),
  ('tripadvisor.com', '', 'listing', 'review site'),
  ('tripadvisor.es', '', 'listing', 'review site'),
  ('tripadvisor.de', '', 'listing', 'review site'),
  ('tripadvisor.co.uk', '', 'listing', 'review site'),
  ('tripadvisor.fr', '', 'listing', 'review site'),
  ('tripadvisor.it', '', 'listing', 'review site'),
  ('yelp.com', '', 'listing', 'review site'),
  ('foursquare.com', '', 'listing', 'place directory'),
  ('maps.google.com', '', 'listing', 'map listing'),
  ('google.com', '/maps', 'listing', 'map listing'),
  ('goo.gl', '/maps', 'listing', 'map listing'),
  ('maps.app.goo.gl', '', 'listing', 'map listing'),
  ('xhamster.com', '', 'listing', 'adult performer directory personalities were imported from'),
  ('pornhub.com', '', 'listing', 'adult performer directory personalities were imported from'),
  ('misterbandb.com', '', 'booking', 'host listing on a booking platform'),
  ('eventbrite.com', '', 'ticketing', 'organizer sale page'),
  ('eventbrite.co.uk', '', 'ticketing', 'organizer sale page'),
  ('eventbrite.de', '', 'ticketing', 'organizer sale page'),
  ('eventfrog.ch', '', 'ticketing', 'organizer sale page')
on conflict (host, path_prefix) do update set kind = excluded.kind, reason = excluded.reason;

-- Host (lowercase, no "www.") and path of a URL. Plain SQL with no SET
-- clause so the planner inlines them; they call built-ins only.
create or replace function public.url_host(p_url text)
returns text language sql immutable parallel safe as $$
  select nullif(regexp_replace(substring(lower(btrim(p_url)) from '^(?:[a-z][a-z0-9+.-]*://)?(?:[^/@?#]*@)?([^/?#:]+)'), '^www\.', ''), '')
$$;

create or replace function public.url_path(p_url text)
returns text language sql immutable parallel safe as $$
  select coalesce(substring(lower(btrim(p_url)) from '^(?:[a-z][a-z0-9+.-]*://)?[^/?#]+(/[^?#]*)'), '/')
$$;

-- Kind of listing site a URL points at, or NULL for any other URL.
create or replace function public.listing_source_kind(p_url text)
returns text
language sql
stable
set search_path = ''
as $$
  select l.kind
    from public.listing_source_hosts l
   where (public.url_host(p_url) = l.host or public.url_host(p_url) like '%.' || l.host)
     and (l.path_prefix = '' or public.url_path(p_url) like l.path_prefix || '%')
   order by case l.kind when 'listing' then 0 when 'booking' then 1 else 2 end
   limit 1
$$;

-- One regex over the registry, for scanning whole tables. Per-row calls of
-- listing_source_kind() took >50 s over events; one regex takes ~13 s.
create or replace function public.listing_source_regex(p_include_ticketing boolean)
returns text
language sql
stable
set search_path = ''
as $$
  select '^(?:[a-z][a-z0-9+.-]*://)?(?:[^/@?#]*@)?(?:[a-z0-9-]+\.)*(?:'
      || string_agg(
           regexp_replace(l.host, '([.+?*^$()\[\]{}|\\])', '\\\1', 'g')
           || case when l.path_prefix = '' then '(?:[:/?#]|$)'
                   else '(?::[0-9]+)?' || regexp_replace(l.path_prefix, '([.+?*^$()\[\]{}|\\])', '\\\1', 'g') end,
           '|')
      || ')'
    from public.listing_source_hosts l
   where p_include_ticketing or l.kind <> 'ticketing'
$$;

revoke all on function public.listing_source_kind(text) from public, anon;
grant execute on function public.listing_source_kind(text) to authenticated, service_role;
revoke all on function public.listing_source_regex(boolean) from public, anon, authenticated;
grant execute on function public.listing_source_regex(boolean) to service_role;

-- One sanitizer for every table that carries a website.
create or replace function public.sanitize_website_field()
returns trigger
language plpgsql
set search_path to 'public'
as $$
declare
  col text := case when tg_table_name = 'personalities' then 'website_url' else 'website' end;
  v text;
  k text;
  t text;
  r jsonb;
  removed jsonb := '{}'::jsonb;
begin
  if tg_table_name = 'personalities' then v := new.website_url; else v := new.website; end if;
  k := public.listing_source_kind(v);
  if k = 'ticketing' and tg_table_name in ('events', 'festivals') then
    k := null;
  end if;
  if tg_table_name in ('events', 'festivals') then
    t := new.ticket_url;
    if coalesce(public.listing_source_kind(t), '') not in ('listing', 'booking') then t := null; end if;
  elsif tg_table_name = 'personalities' then
    -- profile_url is the person's own profile, never the directory they were
    -- imported from (that belongs in personality_sources).
    t := new.profile_url;
    if public.listing_source_kind(t) is null then t := null; end if;
  end if;
  if k is null and t is null then
    return new;
  end if;

  r := to_jsonb(new);
  if k is not null then
    if k = 'booking' and tg_table_name in ('venues', 'hotels') and nullif(r->>'booking_url', '') is null then
      r := r || jsonb_build_object('booking_url', v);
    else
      removed := removed || jsonb_build_object(col, v);
    end if;
    r := r || jsonb_build_object(col, null);
    if r ? 'website_domain' then
      r := r || '{"website_domain": null}'::jsonb;
    end if;
  end if;
  if t is not null then
    if tg_table_name = 'personalities' then
      removed := removed || jsonb_build_object('profile_url', t);
      r := r || '{"profile_url": null}'::jsonb;
    else
      removed := removed || jsonb_build_object('ticket_url', t);
      r := r || '{"ticket_url": null}'::jsonb;
    end if;
  end if;
  if removed <> '{}'::jsonb and r ? 'enrichment_status' then
    r := r || jsonb_build_object('enrichment_status',
      coalesce(r->'enrichment_status', '{}'::jsonb)
        || jsonb_build_object('listing_url_removed', removed || jsonb_build_object('at', now())));
  end if;
  new := jsonb_populate_record(new, r);
  return new;
end;
$$;

drop trigger if exists sanitize_website_before_upsert on public.events;
create trigger sanitize_website_before_upsert before insert or update on public.events
  for each row execute function public.sanitize_website_field();
drop trigger if exists sanitize_website_before_upsert on public.organizations;
create trigger sanitize_website_before_upsert before insert or update on public.organizations
  for each row execute function public.sanitize_website_field();
drop function if exists public.sanitize_event_website_field();

-- Cleans rows stored before the guard. Assigning a column to itself fires the
-- sanitizer above; agendaq events get their own URL back first.
create or replace function public.run_listing_url_sweep(p_batch integer default 150)
returns jsonb
language plpgsql
set search_path to 'public'
as $$
declare
  v_batch int := least(greatest(coalesce(p_batch, 150), 1), 1000);
  -- events may keep a ticketing page as website; venues/organizations may not
  v_re_event text := public.listing_source_regex(false);
  v_re_all text := public.listing_source_regex(true);
  n_events int := 0;
  n_recovered int := 0;
  n_venues int := 0;
  n_orgs int := 0;
  n_hotels int := 0;
  n_festivals int := 0;
  n_news int := 0;
  n_people int := 0;
  n_event_social int := 0;
  -- pg_cron stops a job at 120 s; later tables wait for the next run.
  v_deadline timestamptz := clock_timestamp() + interval '60 seconds';
begin

  if clock_timestamp() > v_deadline then
    return jsonb_build_object('events', n_events, 'events_own_url_recovered', n_recovered, 'venues', n_venues,
      'organizations', n_orgs, 'hotels', n_hotels, 'festivals', n_festivals, 'news_noindexed', n_news,
      'personality_profiles', n_people, 'budget_hit', true);
  end if;

  with c as (
    select v.id from public.venues v
     where v.duplicate_of_id is null
       and v.website ~* v_re_all
       and public.listing_source_kind(v.website) is not null
     limit v_batch for update skip locked
  ), upd as (
    update public.venues v set website = v.website from c where v.id = c.id returning 1
  )
  select count(*) into n_venues from upd;

  if clock_timestamp() > v_deadline then
    return jsonb_build_object('events', n_events, 'events_own_url_recovered', n_recovered, 'venues', n_venues,
      'organizations', n_orgs, 'hotels', n_hotels, 'festivals', n_festivals, 'news_noindexed', n_news,
      'personality_profiles', n_people, 'budget_hit', true);
  end if;

  with c as (
    select o.id from public.organizations o
     where o.website ~* v_re_all
       and public.listing_source_kind(o.website) is not null
     limit v_batch for update skip locked
  ), upd as (
    update public.organizations o set website = o.website from c where o.id = c.id returning 1
  )
  select count(*) into n_orgs from upd;

  if clock_timestamp() > v_deadline then
    return jsonb_build_object('events', n_events, 'events_own_url_recovered', n_recovered, 'venues', n_venues,
      'organizations', n_orgs, 'hotels', n_hotels, 'festivals', n_festivals, 'news_noindexed', n_news,
      'personality_profiles', n_people, 'budget_hit', true);
  end if;

  -- 312 misterbandb hotels carry their listing page as website (booking_url
  -- already holds the same URL).
  with c as (
    select h.id from public.hotels h
     where h.website ~* v_re_all
       and public.listing_source_kind(h.website) is not null
     limit v_batch for update skip locked
  ), upd as (
    update public.hotels h set website = h.website from c where h.id = c.id returning 1
  )
  select count(*) into n_hotels from upd;

  if clock_timestamp() > v_deadline then
    return jsonb_build_object('events', n_events, 'events_own_url_recovered', n_recovered, 'venues', n_venues,
      'organizations', n_orgs, 'hotels', n_hotels, 'festivals', n_festivals, 'news_noindexed', n_news,
      'personality_profiles', n_people, 'budget_hit', true);
  end if;

  -- Festivals were seeded from events' websites (99991795355942) while those
  -- still held listing pages: gayout.com 25, travelgay.com 5, qcal.app 5.
  with c as (
    select f.id from public.festivals f
     where (f.website ~* v_re_event or f.ticket_url ~* v_re_event)
       and (public.listing_source_kind(f.website) in ('listing', 'booking')
            or public.listing_source_kind(f.ticket_url) in ('listing', 'booking'))
     limit v_batch for update skip locked
  ), upd as (
    update public.festivals f set website = f.website from c where f.id = c.id returning 1
  )
  select count(*) into n_festivals from upd;

  if clock_timestamp() > v_deadline then
    return jsonb_build_object('events', n_events, 'events_own_url_recovered', n_recovered, 'venues', n_venues,
      'organizations', n_orgs, 'hotels', n_hotels, 'festivals', n_festivals, 'news_noindexed', n_news,
      'personality_profiles', n_people, 'budget_hit', true);
  end if;

  -- News whose link is an aggregator page (no publisher URL stored) are kept
  -- readable but not indexable; news_url_is_aggregator and the trigger that
  -- holds this are in 99991797690258.
  with c as (
    select a.id from public.news_articles a
     where a.seo_indexable and public.news_url_is_aggregator(a.url)
     limit v_batch for update skip locked
  ), upd as (
    update public.news_articles a set seo_indexable = false from c where a.id = c.id returning 1
  )
  select count(*) into n_news from upd;

  if clock_timestamp() > v_deadline then
    return jsonb_build_object('events', n_events, 'events_own_url_recovered', n_recovered, 'venues', n_venues,
      'organizations', n_orgs, 'hotels', n_hotels, 'festivals', n_festivals, 'news_noindexed', n_news,
      'personality_profiles', n_people, 'budget_hit', true);
  end if;

  -- 7,007 personalities carried the adult directory page they were imported
  -- from (xhamster 5,325, pornhub 1,682) as profile_url, and nowhere else: it
  -- moves into personality_sources (provenance) before the sanitizer clears it.
  with c as (
    select p.id, p.profile_url as u from public.personalities p
     where p.profile_url ~* v_re_all
       and public.listing_source_kind(p.profile_url) is not null
     limit v_batch for update skip locked
  ), src as (
    insert into public.personality_sources (personality_id, source_slug, source_entity_id, source_url, raw)
    select c.id, split_part(public.url_host(c.u), '.', 1), c.u, c.u, jsonb_build_object('moved_from', 'profile_url')
      from c
    on conflict (source_slug, source_entity_id) do nothing
    returning 1
  ), upd as (
    update public.personalities p set profile_url = p.profile_url from c where p.id = c.id returning 1
  )
  select count(*) into n_people from upd;

  if clock_timestamp() > v_deadline then
    return jsonb_build_object('events', n_events, 'events_own_url_recovered', n_recovered, 'venues', n_venues,
      'organizations', n_orgs, 'hotels', n_hotels, 'festivals', n_festivals, 'news_noindexed', n_news,
      'personality_profiles', n_people, 'budget_hit', true);
  end if;

  -- Event social links that are not the event's: the OutSavvy listing site's
  -- own accounts (~160 events, import stopped 2026-04), share widgets (74) and
  -- a Twitter search page (708 World Naked Bike Ride events). 50 per run
  -- (~17 s); _shared/social.ts now drops search/share_channel at ingest.
  with c as (
    select ev.id from public.events ev
     where ev.duplicate_of_id is null and jsonb_typeof(ev.social_links) = 'object'
       and exists (select 1 from jsonb_each_text(ev.social_links) x(k, v)
                    where v ~* '^https?://(www\.)?(twitter\.com/outsavvy/?$|x\.com/outsavvy/?$|instagram\.com/outsavvy/?$|bsky\.app/profile/outsavvy\.bsky\.social/?$|facebook\.com/(sharer|share_channel)|(twitter|x)\.com/search)')
     limit 50 for update skip locked
  ), upd as (
    update public.events ev
       set social_links = (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(ev.social_links) e(k, v)
                            where not (jsonb_typeof(v) = 'string' and v #>> '{}' ~* '^https?://(www\.)?(twitter\.com/outsavvy/?$|x\.com/outsavvy/?$|instagram\.com/outsavvy/?$|bsky\.app/profile/outsavvy\.bsky\.social/?$|facebook\.com/(sharer|share_channel)|(twitter|x)\.com/search)'))
      from c where ev.id = c.id
    returning 1
  )
  select count(*) into n_event_social from upd;

  if clock_timestamp() > v_deadline then
    return jsonb_build_object('events', n_events, 'events_own_url_recovered', n_recovered, 'venues', n_venues,
      'organizations', n_orgs, 'hotels', n_hotels, 'festivals', n_festivals, 'news_noindexed', n_news,
      'personality_profiles', n_people, 'event_social', n_event_social, 'budget_hit', true);
  end if;

  -- Events last: one events row costs ~400 ms through its triggers, so the
  -- cheap tables are not starved behind the events backlog.
  -- The regex finds candidates cheaply; listing_source_kind() confirms, so a
  -- row the trigger would leave alone is never rewritten on every run.
  with c as (
    select e.id, coalesce(public.listing_source_kind(e.website) in ('listing', 'booking'), false) as bad_site
      from public.events e
     where e.duplicate_of_id is null
       and (e.website ~* v_re_event or e.ticket_url ~* v_re_event)
       and (public.listing_source_kind(e.website) in ('listing', 'booking')
            or public.listing_source_kind(e.ticket_url) in ('listing', 'booking'))
     limit least(v_batch, 100)  -- ~40 s, so a run that starts events late still ends before 120 s
       for update skip locked
  ), own as (
    select c.id,
           (select x.u
              from public.event_sources es
              cross join lateral (
                select case when btrim(es.payload->'raw'->'data'->>'url') ~* '^https?://'
                            then btrim(es.payload->'raw'->'data'->>'url')
                            else 'https://' || btrim(es.payload->'raw'->'data'->>'url') end u
              ) x
             where es.event_id = c.id
               and es.source_slug = 'agendaq'
               and btrim(es.payload->'raw'->'data'->>'url') ~* '^(https?://)?[^/\s]+\.[a-z]{2,}(/\S*)?$'
               and public.listing_source_kind(x.u) is null
             limit 1) as url
      from c
     where c.bad_site
  ), upd as (
    update public.events e
       set website = coalesce(own.url, e.website)
      from c left join own on own.id = c.id
     where e.id = c.id
    returning own.url
  )
  select count(*), count(url) into n_events, n_recovered from upd;

  -- Backlog drained: drop from every 5 minutes to daily, in the registry
  -- (canonical) and in pg_cron. An idle full scan still costs ~15 s.
  if n_events = 0 and n_venues = 0 and n_orgs = 0 and n_hotels = 0 and n_festivals = 0 and n_news = 0 and n_people = 0 and n_event_social = 0 then
    update public.admin_automations
       set schedule = '40 16 * * *', updated_at = now()
     where slug = 'listing_url_sweep' and schedule <> '40 16 * * *';
    if found then
      perform cron.alter_job(j.jobid, schedule := '40 16 * * *')
         from cron.job j where j.jobname = 'listing_url_sweep';
    end if;
  end if;

  return jsonb_build_object('events', n_events, 'events_own_url_recovered', n_recovered,
                            'venues', n_venues, 'organizations', n_orgs, 'hotels', n_hotels,
                            'festivals', n_festivals, 'news_noindexed', n_news,
                            'personality_profiles', n_people, 'event_social', n_event_social);
end;
$$;

revoke all on function public.run_listing_url_sweep(integer) from public, anon, authenticated;
grant execute on function public.run_listing_url_sweep(integer) to service_role;

-- Dry run on prod: 100 events took 39.6 s (~400 ms per row, the events
-- trigger stack). Each run stops starting new tables after 60 s and caps the
-- events batch at 100, so it ends inside pg_cron's 120 s. At every 5 minutes
-- the ~65k-row events backlog drains in about two days; the first
-- run that finds nothing moves the job to daily (16:40 UTC) itself.
select cron.schedule('listing_url_sweep', '*/5 * * * *', $c$SELECT public.run_listing_url_sweep(150)$c$);

insert into public.admin_automations (slug, name, description, managed_by, enabled, trigger, conditions, action, schedule)
values ('listing_url_sweep', 'listing_url_sweep',
  'Removes links to the listing sites events, venues and organizations were scraped from (registry: listing_source_hosts). Restores agendaq events'' own URL from the import payload.',
  'system', true, '{"type":"schedule"}'::jsonb, '[]'::jsonb,
  '{"type":"cron","command":"SELECT public.run_listing_url_sweep(150)","jobname":"listing_url_sweep"}'::jsonb,
  '*/5 * * * *')
on conflict (slug) do update set
  enabled = excluded.enabled, action = excluded.action, schedule = excluded.schedule,
  description = excluded.description, updated_at = now();

do $verify$
begin
  if public.listing_source_kind('https://sanfrancisco.gaycities.com/events/1-x') is distinct from 'listing'
     or public.listing_source_kind('WWW.AGENDAQ.FR/fr/agenda/x') is distinct from 'listing'
     or public.listing_source_kind('https://www.google.com/maps/place/x') is distinct from 'listing'
     or public.listing_source_kind('https://www.misterbandb.com/r/1') is distinct from 'booking'
     or public.listing_source_kind('https://www.eventbrite.com/e/1') is distinct from 'ticketing' then
    raise exception 'P1 failed: listing_source_kind misses a listing URL';
  end if;
  if public.listing_source_kind('https://www.google.com/search?q=x') is not null
     or public.listing_source_kind('https://heavenclub.ch/?ref=gaycities.com') is not null
     or public.listing_source_kind('https://notgaycities.com/') is not null
     or public.listing_source_kind(null) is not null then
    raise exception 'P2 failed: listing_source_kind flags a URL that is not a listing site';
  end if;
  if 'https://SanFrancisco.gaycities.com/events/1' !~* public.listing_source_regex(false)
     or 'https://www.google.com/maps/place/x' !~* public.listing_source_regex(false)
     or 'https://www.eventbrite.com/e/1' ~* public.listing_source_regex(false)
     or 'https://www.eventbrite.com/e/1' !~* public.listing_source_regex(true)
     or 'https://notgaycities.com/' ~* public.listing_source_regex(true)
     or 'https://gaycities.com.example.org/' ~* public.listing_source_regex(true) then
    raise exception 'P2b failed: listing_source_regex disagrees with listing_source_kind';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'sanitize_website_before_upsert'
                  and tgrelid = 'public.organizations'::regclass and not tgisinternal) then
    raise exception 'P3 failed: organizations has no website sanitizer';
  end if;
  if not exists (select 1 from cron.job where jobname = 'listing_url_sweep') then
    raise exception 'P4 failed: listing_url_sweep not scheduled';
  end if;
  if has_function_privilege('anon', 'public.run_listing_url_sweep(integer)', 'execute') then
    raise exception 'P5 failed: anon can execute run_listing_url_sweep';
  end if;
end $verify$;
