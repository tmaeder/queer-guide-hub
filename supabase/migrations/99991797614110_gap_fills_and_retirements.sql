-- Gap fills and retirements from the 2026-12-18 data-quality analysis.
--
-- All new batch jobs here select FOR UPDATE SKIP LOCKED. Dry runs on prod
-- (2026-12-18) repeatedly stalled "while locking tuple in relation events":
-- long batch transactions hold rows for minutes, and a writer that waits on them
-- is how one slow job turns into a cascade of statement timeouts.
--
-- 1. City timezone fill. 7,265 of 10,949 indexable cities had no timezone. The
--    rule is the one run_event_timezone_fill validated on 35,332 events (99.71%
--    agreement within 250 km): nearest timezone-bearing city in the same country
--    within 250 km; otherwise the country's single timezone, but only where every
--    timezone-bearing city of that country agrees (a blanket country fallback
--    would label every Los Angeles row America/New_York). Fills NULLs only, never
--    overwrites. Every visit is stamped, so an unfillable city is tried once.
--    Batched (every city write goes through the geo spine to the search reindex).
-- 2. Event series tag fill. An upcoming untagged event inherits the tags of the
--    most recently tagged sibling in its own series (same series_key): a weekly
--    night's tags are the series' tags. 513 rows on 2026-12-18. Fills only empty
--    tags, stamps field_provenance.tags.
-- 3. geo_address_drain: 5 rows per 5-min run could not keep up (17,809 queued,
--    oldest 80 days). Raised to 20.
-- 4. Neutralise the enqueue_content_enrichment trigger function. It posts to the pgmq queue
--    `content_processing`, retired in P3, so every INSERT on venues, events,
--    news_articles and personalities logged "Invalid queue name" and did nothing.
--    Geo-linking (geo-link-content cron) and embeddings (workers/ingest) run on
--    their own schedules.
-- 5. Mark dead sources [RETIRED] in the registry (already disabled), so the
--    health check stops reporting them as paused-and-failing: queer-connect
--    (HTTP 404 since 2026-11-18), Eventbrite (500 consecutive breaker failures
--    since 2026-08-30), Awin (breaker open since 2026-10-12).
-- 6. Flag Paradise Beach (Thassos): its description is about Mykonos.

-- 1 ----------------------------------------------------------------------------
create or replace function public.run_city_timezone_fill(p_batch integer default 200)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $fn$
declare
  r record;
  v_tz text;
  v_src text;
  v_filled int := 0;
  v_none int := 0;
begin
  for r in
    select c.id, c.country_id, c.latitude::float8 lat, c.longitude::float8 lng
      from public.cities c
     where c.duplicate_of_id is null
       and nullif(btrim(c.timezone), '') is null
       and c.latitude is not null and c.longitude is not null
       and not (coalesce(c.enrichment_status, '{}'::jsonb) ? 'city_timezone_fill')
     order by c.seo_indexable desc, c.id
     limit greatest(1, p_batch)
     -- skip rows another batch holds instead of waiting on them (see header)
     for update of c skip locked
  loop
    v_tz := null; v_src := null;

    select n.timezone into v_tz
      from public.cities n
     where n.duplicate_of_id is null and n.id <> r.id
       and n.country_id = r.country_id
       and nullif(btrim(n.timezone), '') is not null
       and n.latitude between r.lat - 2.5 and r.lat + 2.5
       and n.longitude between r.lng - 3.5 and r.lng + 3.5
       and public.haversine_m(r.lat::numeric, r.lng::numeric, n.latitude::numeric, n.longitude::numeric) <= 250000
     order by public.haversine_m(r.lat::numeric, r.lng::numeric, n.latitude::numeric, n.longitude::numeric)
     limit 1;
    if v_tz is not null then
      v_src := 'derived:nearest_city_250km';
    else
      select min(n.timezone) into v_tz
        from public.cities n
       where n.duplicate_of_id is null and n.country_id = r.country_id
         and nullif(btrim(n.timezone), '') is not null
      having count(distinct n.timezone) = 1;
      if v_tz is not null then v_src := 'derived:single_timezone_country'; end if;
    end if;

    if v_tz is not null then
      update public.cities
         set timezone = v_tz,
             field_provenance = coalesce(field_provenance, '{}'::jsonb)
               || jsonb_build_object('timezone', jsonb_build_object('source', v_src, 'at', now())),
             enrichment_status = coalesce(enrichment_status, '{}'::jsonb)
               || jsonb_build_object('city_timezone_fill', jsonb_build_object('at', now(), 'filled', true))
       where id = r.id and nullif(btrim(timezone), '') is null;
      v_filled := v_filled + 1;
    else
      update public.cities
         set enrichment_status = coalesce(enrichment_status, '{}'::jsonb)
               || jsonb_build_object('city_timezone_fill', jsonb_build_object('at', now(), 'filled', false))
       where id = r.id;
      v_none := v_none + 1;
    end if;
  end loop;
  return jsonb_build_object('filled', v_filled, 'unfillable', v_none);
end
$fn$;
revoke all on function public.run_city_timezone_fill(integer) from public, anon, authenticated;

-- 2 ----------------------------------------------------------------------------
create or replace function public.run_event_series_tag_fill(p_batch integer default 200)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $fn$
declare
  v_n int;
begin
  -- Only events that HAVE a tagged sibling are touched: an events UPDATE costs
  -- ~265 ms once its triggers run (measured 2026-12-18), so stamping the ~3,300
  -- series events with no donor would be pure load. A filled row leaves the
  -- selector by no longer being untagged, so no visit stamp is needed.
  with target as (
    select e.id, e.series_key from public.events e
     where e.duplicate_of_id is null and e.status = 'active'
       and e.start_date >= now() and e.series_key is not null
       and coalesce(cardinality(e.tags), 0) = 0
       and exists (select 1 from public.events s
                    where s.series_key = e.series_key and s.id <> e.id
                      and s.duplicate_of_id is null and coalesce(cardinality(s.tags), 0) > 0)
     limit greatest(1, p_batch)
     for update of e skip locked
  ), donor as (
    select distinct on (t.id) t.id, s.id donor_id, s.tags
      from target t
      join public.events s on s.series_key = t.series_key and s.id <> t.id
       and s.duplicate_of_id is null and coalesce(cardinality(s.tags), 0) > 0
     order by t.id, s.updated_at desc
  )
  update public.events e
     set tags = d.tags,
         field_provenance = coalesce(e.field_provenance, '{}'::jsonb)
           || jsonb_build_object('tags', jsonb_build_object('source', 'derived:series_sibling',
                                                            'donor_event_id', d.donor_id, 'at', now()))
    from donor d
   where e.id = d.id and coalesce(cardinality(e.tags), 0) = 0;
  get diagnostics v_n = row_count;
  return jsonb_build_object('filled', v_n);
end
$fn$;
revoke all on function public.run_event_series_tag_fill(integer) from public, anon, authenticated;

insert into public.admin_automations (slug, name, description, managed_by, enabled, schedule, trigger, action)
values
  ('city_timezone_fill', 'Cities: timezone fill',
   'Fills NULL cities.timezone from the nearest timezone-bearing city in the same country within 250 km, else a single-timezone country. Each city visited once. See 99991797614110.',
   'system', true, '43 */2 * * *', '{"type":"schedule"}'::jsonb,
   jsonb_build_object('type', 'cron', 'command',
     $c$SET statement_timeout='240s'; SELECT public.run_city_timezone_fill(200);$c$)),
  ('event_series_tag_fill', 'Events: tags from series siblings',
   'An upcoming untagged event in a series inherits the tags of its most recently tagged sibling. See 99991797614110.',
   'system', true, '29 */3 * * *', '{"type":"schedule"}'::jsonb,
   jsonb_build_object('type', 'cron', 'command',
     $c$SET statement_timeout='240s'; SELECT public.run_event_series_tag_fill(200);$c$))
on conflict (slug) do nothing;

do $cron$
declare
  r record;
begin
  for r in select slug, schedule, public.admin_automation_effective_command(slug, action->>'command') cmd
             from public.admin_automations
            where slug in ('city_timezone_fill', 'event_series_tag_fill')
  loop
    if not exists (select 1 from cron.job where jobname = r.slug) then
      perform cron.schedule(r.slug, r.schedule, r.cmd);
    end if;
  end loop;
end
$cron$;

-- 3 ----------------------------------------------------------------------------
update public.admin_automations
   set action = jsonb_set(action, '{job,body,batch_size}', '20'::jsonb),
       updated_at = now()
 where slug = 'geo_address_drain'
   and (action #>> '{job,body,batch_size}')::int < 20;

-- 4 ----------------------------------------------------------------------------
-- Neutralise in place rather than DROP TRIGGER: dropping a trigger takes ACCESS
-- EXCLUSIVE on events/venues/news_articles/personalities, which on 2026-12-18 could
-- not be acquired within 5 s on events, and a failed lock inside db push aborts
-- every migration queued behind it. CREATE OR REPLACE FUNCTION takes no table lock.
create or replace function public.enqueue_content_enrichment_on_insert()
returns trigger
language plpgsql
as $fn$
begin
  -- Retired (99991797614110): this posted to the pgmq queue content_processing,
  -- which P3 retired, so it only logged "Invalid queue name" on every insert.
  -- Geo-linking and embeddings run from their own crons. Safe to drop the
  -- triggers in a quiet window.
  return new;
end
$fn$;

-- 5 ----------------------------------------------------------------------------
update public.admin_automations
   set description = '[RETIRED 2026-12-18: ' || v.reason || '] ' || coalesce(description, ''),
       updated_at = now()
  from (values
    ('pipeline_queer_connect_weekly', 'source answers HTTP 404 since 2026-11-18'),
    ('ev_fill_eventbrite',            '500 consecutive breaker failures since 2026-08-30'),
    ('mp_fill_awin',                  'breaker open since 2026-10-12, 0 successes')
  ) v(slug, reason)
 where admin_automations.slug = v.slug
   and admin_automations.enabled = false
   and coalesce(admin_automations.description, '') not like '[RETIRED%';

-- 6 ----------------------------------------------------------------------------
update public.venues
   set needs_attention = true,
       enrichment_status = coalesce(enrichment_status, '{}'::jsonb)
         || jsonb_build_object('description_wrong_place',
              jsonb_build_object('at', now(), 'detail', 'description describes Mykonos; the row is in Thassos'))
 where duplicate_of_id is null and name = 'Paradise Beach' and city = 'Thassos'
   and description ilike '%Mykonos%';

do $verify$
begin
  if position('content_processing' in regexp_replace(
       pg_get_functiondef('public.enqueue_content_enrichment_on_insert()'::regprocedure), '--[^\n]*', '', 'g')) > 0 then
    raise exception 'P1 failed: enqueue_content_enrichment_on_insert still posts to the retired queue';
  end if;
  if not exists (select 1 from cron.job where jobname = 'city_timezone_fill')
     or not exists (select 1 from cron.job where jobname = 'event_series_tag_fill') then
    raise exception 'P2 failed: a fill job is not scheduled';
  end if;
end
$verify$;
