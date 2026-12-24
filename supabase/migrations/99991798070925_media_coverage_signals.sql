-- Logo and photo coverage for venues, organizations and upcoming events, and
-- whether the logo queue is still draining (2026-12-23).
--
-- Nothing reported image coverage: a stalled logo worker or a paused photo cron
-- read exactly like a finished one. The probe reports coverage (advisory) and
-- the logo queue's drain: pending non-event jobs with none finished in 24 hours
-- means the engine stopped, which check-pipeline-health.mjs fails on.
-- Venues exclude cruising areas and toilets, which are never photographed.

create or replace function public.media_coverage_signals()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  select jsonb_build_object(
    'probe_ok', true,
    'venues', (select jsonb_build_object(
        'live', count(*),
        'with_logo', count(*) filter (where logo_url is not null),
        'with_photo', count(*) filter (where cardinality(coalesce(images, '{}')) > 0))
      from public.venues
      where duplicate_of_id is null and closed_at is null
        and coalesce(category, '') not in ('cruising', 'toilet')),
    'organizations', (select jsonb_build_object(
        'live', count(*),
        'with_logo', count(*) filter (where logo_url is not null),
        'with_photo', count(*) filter (where cover_image_url is not null or cardinality(coalesce(images, '{}')) > 0))
      from public.organizations where duplicate_of_id is null),
    'events_upcoming', (select jsonb_build_object(
        'live', count(*),
        'with_photo', count(*) filter (where cardinality(coalesce(images, '{}')) > 0))
      from public.events
      where duplicate_of_id is null and coalesce(end_date, start_date) >= now()),
    'logo_jobs_pending', (select count(*) from public.logo_quality_jobs
      where status in ('pending', 'retry') and entity_table <> 'events'),
    'logo_jobs_review', (select count(*) from public.logo_quality_jobs where status = 'review'),
    'logo_jobs_finished_24h', (select count(*) from public.logo_quality_jobs
      where checked_at > now() - interval '24 hours' and status not in ('pending', 'processing', 'retry'))
  )
$$;
revoke all on function public.media_coverage_signals() from public, anon, authenticated;
grant execute on function public.media_coverage_signals() to service_role;

-- The probe scans venues and events (~15 s on prod), past PostgREST's 8 s
-- ceiling, so the nightly check reads it from health_signal_snapshots.
do $patch$
declare
  v_names text[] := public.health_signal_snapshot_names();
begin
  if 'media_coverage_signals' = any (v_names) then return; end if;
  -- Rebuilt from the live value, not a text anchor: the stored body is a
  -- normalised '{...}'::text[] literal whose formatting other migrations change.
  execute format($f$create or replace function public.health_signal_snapshot_names()
    returns text[] language sql immutable as $b$ select %L::text[] $b$$f$,
    array_append(v_names, 'media_coverage_signals'));
end
$patch$;

do $verify$
begin
  if not 'media_coverage_signals' = any (public.health_signal_snapshot_names()) then
    raise exception 'media_coverage_signals: not in the health snapshot rotation';
  end if;
  if has_function_privilege('anon', 'public.media_coverage_signals()', 'execute')
     or has_function_privilege('authenticated', 'public.media_coverage_signals()', 'execute') then
    raise exception 'media_coverage_signals: reachable by a client role';
  end if;
end
$verify$;
