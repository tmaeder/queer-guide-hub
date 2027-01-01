-- TripAdvisor enrichment for venues we already hold, and retraction of a fake
-- TomTom "rating".
--
-- MEASURED 2026-01-01 over 100,859 live venues:
--   * tripadvisor_id / _rating / _review_count: 0 / 0 / 0. 2,141 venues carry
--     data_source='tripadvisor', but the old import never stored location_id,
--     so nothing can be backfilled for free.
--   * tomtom_rating: 577 rows, 318 of them exactly 2.6, range 1.6..5.8. The
--     TomTom Search API returns no review rating at all; these values are not
--     ratings. They were published to crawlers as an aggregateRating. No writer
--     has set a non-null value since the content_revisions trail began, so
--     clearing the column is enough; there is no producer to seal.
--     Clearing it moves no page to 'thin': 0 of the 538 indexable rows depend on
--     it in venue_has_substance (measured with the value nulled).
--
-- The enrichment is edge function venue-enrich-tripadvisor on the job runtime,
-- daily, capped below the Content API's free 5,000 calls/month.

set local statement_timeout = '120s';

select set_config('app.actor', 'migration:99991798811038_tripadvisor_venue_enrichment', true);

update public.venues set tomtom_rating = null where tomtom_rating is not null;

-- Calls spent this calendar month, read from the per-venue stamps the function writes.
create or replace function public.tripadvisor_calls_this_month()
returns integer
language sql stable
set search_path = ''
as $$
  select coalesce(sum((v.enrichment_status->'tripadvisor'->>'calls')::int), 0)::int
    from public.venues v
   where v.enrichment_status ? 'tripadvisor'
     and (v.enrichment_status->'tripadvisor'->>'at')::timestamptz >= date_trunc('month', now());
$$;

-- Work list: geocoded, live, public venues with no TripAdvisor id, never asked or
-- asked more than 180 days ago. Cruising spots and public toilets are not
-- TripAdvisor listings; safety-gated venues are not sent to a third party.
create or replace function public.venues_due_for_tripadvisor(p_limit integer default 75)
returns table (id uuid, name text, latitude numeric, longitude numeric, website text, phone text, enrichment_status jsonb)
language sql stable
set search_path = ''
as $$
  select v.id, v.name, v.latitude, v.longitude, v.website, v.phone, v.enrichment_status
    from public.venues v
   where v.duplicate_of_id is null
     and v.closed_at is null
     and coalesce(v.review_status, '') <> 'archived'
     and not coalesce(v.safety_gated, false)
     and v.tripadvisor_id is null
     and v.latitude is not null and v.longitude is not null
     and coalesce(v.category, '') not in ('cruising', 'toilet')
     and coalesce(btrim(v.name), '') <> ''
     and (not (coalesce(v.enrichment_status, '{}'::jsonb) ? 'tripadvisor')
          or (v.enrichment_status->'tripadvisor'->>'at')::timestamptz < now() - interval '180 days')
   order by v.seo_indexable desc nulls last, v.quality_score desc nulls last, v.id
   limit least(greatest(coalesce(p_limit, 75), 1), 500);
$$;

-- Breaker for the job; without a row the breaker can never trip.
insert into public.api_circuit_breakers (api_name, state, threshold, reset_timeout_seconds)
values ('tripadvisor', 'closed', 5, 900)
on conflict (api_name) do nothing;

revoke all on function public.tripadvisor_calls_this_month() from public, anon, authenticated;
revoke all on function public.venues_due_for_tripadvisor(integer) from public, anon, authenticated;
grant execute on function public.tripadvisor_calls_this_month() to service_role;
grant execute on function public.venues_due_for_tripadvisor(integer) to service_role;

insert into public.admin_automations (slug, name, description, managed_by, enabled, trigger, conditions, action, schedule)
values (
  'venue_enrich_tripadvisor',
  'Attach TripAdvisor id, rating and reviews to venues',
  'Daily at 06:47: venue-enrich-tripadvisor matches up to 75 venues by name + coordinates (search within 200 m, details within 150 m) and fills tripadvisor_id / _rating / _review_count if empty. Capped at 4,500 calls per month (free tier is 5,000). Every visit is stamped in enrichment_status.tripadvisor.',
  'system', true, '{"type":"schedule"}'::jsonb, '[]'::jsonb,
  jsonb_build_object('type','cron','jobname','venue-enrich-tripadvisor','command',
$cmd$
  SELECT net.http_post(
    url := 'https://xqeacpakadqfxjxjcewc.supabase.co/functions/v1/venue-enrich-tripadvisor',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='legacy_anon_key'),
      'x-internal-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='internal_invoke_secret')
    ),
    body := '{"batch_limit":75}'::jsonb,
    timeout_milliseconds := 300000
  );
$cmd$),
  '47 6 * * *'
)
on conflict (slug) do update
  set name = excluded.name, description = excluded.description, schedule = excluded.schedule;

do $$
begin
  perform cron.unschedule('venue-enrich-tripadvisor');
exception when others then null;
end $$;

select cron.schedule(a.action->>'jobname', a.schedule, a.action->>'command')
from public.admin_automations a
where a.slug = 'venue_enrich_tripadvisor' and a.enabled and not (a.action ? 'job');

do $adopt$
declare v_out text;
begin
  if exists (select 1 from public.admin_automations where slug = 'venue_enrich_tripadvisor' and not (action ? 'job')) then
    v_out := public.job_runtime_adopt_invoke_automation('venue_enrich_tripadvisor', 'venue-enrich-tripadvisor');
    raise notice 'venue_enrich_tripadvisor -> %', v_out;
  end if;
end
$adopt$;

do $verify$
begin
  if exists (select 1 from public.venues where tomtom_rating is not null) then
    raise exception 'P1 failed: tomtom_rating still set';
  end if;
  if not exists (
    select 1 from public.admin_automations a
    join cron.job j on j.jobname = a.action->>'jobname' and j.active
    where a.slug = 'venue_enrich_tripadvisor' and a.enabled
  ) then
    raise exception 'P2 failed: venue_enrich_tripadvisor is not scheduled';
  end if;
  if has_function_privilege('anon', 'public.venues_due_for_tripadvisor(integer)', 'EXECUTE') then
    raise exception 'P3 failed: anon can call venues_due_for_tripadvisor';
  end if;
end
$verify$;
