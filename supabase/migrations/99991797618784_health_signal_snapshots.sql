-- Health-signal snapshots, plus two sentinel corrections.
--
-- WHY. On 2026-12-18 the 06:00 nightly health check had been red for 5+ nights,
-- and ~30 of its probes returned HTTP 500: almost all `57014 statement timeout`.
-- PostgREST runs as `authenticator`, pinned to statement_timeout=8s, and
-- pipeline_hygiene_stats() alone ran for more than 60 s on prod. The probes were
-- competing for the saturated instance they were meant to measure, and a probe
-- that cannot run reports nothing, so the health check was blind exactly when the
-- platform needed it. Its error text ("RPC missing?") also pointed the wrong way:
-- every one of these functions exists.
--
-- 1. health_signal_snapshots. A cron refreshes ONE probe every two minutes, in a
--    fixed rotation picked from the clock, under a 300 s ceiling and with
--    service_role claims. Rotating by clock instead of by "oldest first" is
--    deliberate: pg_cron runs its command in one transaction, so a probe that
--    always times out would roll back its own attempt stamp and be picked again
--    forever, starving the rest. By clock, a bad probe costs only its own slot.
--    scripts/check-pipeline-health.mjs uses a fresh (<= 8 h) successful snapshot
--    in place of the live call, and still calls live when none exists.
--
-- 2. event_geo_derivation_signals(): `stuck_fillable_coords` counted events whose
--    coordinates a human deliberately retracted (`retracted_wrong_city_centroid`,
--    `retracted_unverified_event_point`). run_event_geo_fill() already refuses to
--    refill those, by design, so the signal and the selector disagreed and the
--    nightly reported "50 -> 321 stuck" for rows that are correctly empty. They
--    are excluded from the stuck count and reported as `retracted_coords`.
--
-- 3. automation_unscheduled(): an enabled registry row with a schedule and no
--    cron job runs NOTHING while reading as enabled. That is how the paused
--    `rpc` rows (no stored command, so the reconciler cannot recreate them) stayed
--    dead. Wired into the health script as a hard failure.

create table if not exists public.health_signal_snapshots (
  name         text primary key,
  result       jsonb,
  ok           boolean not null default false,
  error        text,
  duration_ms  integer,
  measured_at  timestamptz,
  attempted_at timestamptz
);
alter table public.health_signal_snapshots enable row level security;
revoke all on public.health_signal_snapshots from anon, authenticated;
grant select on public.health_signal_snapshots to service_role;

-- The probes that time out under load. Zero-argument functions only; each returns
-- what PostgREST would return for a bare POST.
create or replace function public.health_signal_snapshot_names()
returns text[]
language sql immutable
as $$
  select array[
    'pipeline_hygiene_stats','tag_hygiene_stats','dead_gaycities_image_signals',
    'staging_orphan_signals','event_dup_signals','city_country_polygon_conflicts',
    'venue_dup_signals','personality_wikidata_signals','city_wikidata_signals',
    'admin_automation_tracking_gaps','get_stale_embedding_backlog','city_scalar_defects',
    'news_image_signals','news_podcast_signals','news_quality_verdict_signals',
    'news_enrichment_signals','styleguide_content_drift','event_schedule_signals',
    'content_revision_signals','tag_disowned_prose_signals','geo_dedup_signals',
    'news_index_signals','phone_format_signals','event_venue_link_signals',
    'event_geo_derivation_signals','venue_accessibility_evidence_signals',
    'city_region_signals','city_region_polygon_signals','venue_city_text_signals',
    'logo_platform_signals','venue_source_location_signals','venue_category_signals',
    'venue_city_coord_signals','city_publication_signals','city_name_twin_signals',
    'kink_filter_signals','review_autonomy_signals'
  ]::text[]
$$;

create or replace function public.refresh_health_signal_snapshot(p_name text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $fn$
declare
  v_names text[] := public.health_signal_snapshot_names();
  v_name  text;
  v_proc  record;
  v_sql   text;
  v_res   jsonb;
  v_t0    timestamptz;
  v_ms    integer;
begin
  v_name := coalesce(p_name,
    v_names[1 + ((extract(epoch from now())::bigint / 120) % array_length(v_names, 1))::int]);

  select p.oid, p.proretset, t.typtype
    into v_proc
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'public'
    join pg_type t on t.oid = p.prorettype
   where p.proname = v_name and p.pronargs = p.pronargdefaults
   order by p.pronargs
   limit 1;

  if v_proc.oid is null then
    insert into public.health_signal_snapshots (name, ok, error, attempted_at)
    values (v_name, false, 'function not found', now())
    on conflict (name) do update set ok = false, error = excluded.error, attempted_at = now();
    return jsonb_build_object('name', v_name, 'ok', false, 'error', 'function not found');
  end if;

  -- Same shape PostgREST returns: a set or a composite comes back as rows.
  if v_proc.proretset then
    v_sql := format('select coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) from public.%I() t', v_name);
  elsif v_proc.typtype = 'c' then
    v_sql := format('select to_jsonb(t) from public.%I() t', v_name);
  else
    v_sql := format('select to_jsonb(public.%I())', v_name);
  end if;

  -- Probes gate on the service role; cron carries no JWT.
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('request.jwt.claim.role', 'service_role', true);

  v_t0 := clock_timestamp();
  begin
    execute v_sql into v_res;
    v_ms := round(extract(epoch from clock_timestamp() - v_t0) * 1000);
    insert into public.health_signal_snapshots (name, result, ok, error, duration_ms, measured_at, attempted_at)
    values (v_name, v_res, true, null, v_ms, now(), now())
    on conflict (name) do update
      set result = excluded.result, ok = true, error = null, duration_ms = excluded.duration_ms,
          measured_at = now(), attempted_at = now();
  exception when others then
    v_ms := round(extract(epoch from clock_timestamp() - v_t0) * 1000);
    -- A failed refresh keeps the last good result and says it failed.
    insert into public.health_signal_snapshots (name, ok, error, duration_ms, attempted_at)
    values (v_name, false, left(sqlerrm, 300), v_ms, now())
    on conflict (name) do update
      set error = excluded.error, duration_ms = excluded.duration_ms, attempted_at = now();
    return jsonb_build_object('name', v_name, 'ok', false, 'error', left(sqlerrm, 300));
  end;
  return jsonb_build_object('name', v_name, 'ok', true, 'ms', v_ms);
end
$fn$;
revoke all on function public.refresh_health_signal_snapshot(text) from public, anon, authenticated;

-- Registry row first, then the cron (the registry is canonical).
insert into public.admin_automations (slug, name, description, managed_by, enabled, schedule, trigger, action)
values (
  'health_signal_snapshot_refresh',
  'Health signal snapshots',
  'Refreshes one slow health probe every 2 min in a clock-based rotation, so the nightly health check can read results that time out live. See 99991797618784.',
  'system', true, '1-59/2 * * * *', '{"type":"schedule"}'::jsonb,
  jsonb_build_object('type', 'cron', 'command',
    $c$SET statement_timeout='300s'; SELECT public.refresh_health_signal_snapshot();$c$))
on conflict (slug) do nothing;

do $cron$
begin
  if not exists (select 1 from cron.job where jobname = 'health_signal_snapshot_refresh') then
    perform cron.schedule('health_signal_snapshot_refresh', '1-59/2 * * * *',
      (select public.admin_automation_effective_command(slug, action->>'command')
         from public.admin_automations where slug = 'health_signal_snapshot_refresh'));
  end if;
end
$cron$;

-- ---------------------------------------------------------------------------
-- 2. event_geo_derivation_signals: exclude deliberate retractions.
-- ---------------------------------------------------------------------------
do $patch$
declare
  v_src text := pg_get_functiondef('public.event_geo_derivation_signals()'::regprocedure);
  v_a1 text := 'select e.id, e.latitude, e.longitude, e.timezone tz, e.enrichment_status es,';
  v_a2 text := E'''stuck_fillable_coords'', (select count(*) from gap\n      where (es ? ''event_geo_fill'')';
  v_a3 text := E'''probe_ok'', true,';
  v_chk text;
  v_n  int;
begin
  if position('retracted_coords' in v_src) > 0 then
    raise notice 'event_geo_derivation_signals already excludes retractions';
    return;
  end if;
  foreach v_chk in array array[v_a1, v_a2, v_a3] loop
    v_n := (length(v_src) - length(replace(v_src, v_chk, ''))) / length(v_chk);
    if v_n <> 1 then
      raise exception 'anchor not found exactly once in event_geo_derivation_signals: %', v_chk;
    end if;
  end loop;
  v_src := replace(v_src,
    'select e.id, e.latitude, e.longitude, e.timezone tz, e.enrichment_status es,',
    'select e.id, e.latitude, e.longitude, e.timezone tz, e.enrichment_status es,'
    || E'\n           (coalesce(e.field_provenance->''latitude''->>''source'', '''') like ''retracted_%'''
    || E'\n            or coalesce(e.field_provenance->''longitude''->>''source'', '''') like ''retracted_%'') retracted,');
  v_src := replace(v_src, v_a2, v_a2 || ' and not retracted');
  v_src := replace(v_src, v_a3, v_a3
    || E'\n    -- reviewed: a human removed a wrong centroid; the fill must never refill these'
    || E'\n    ''retracted_coords'', (select count(*) from gap where retracted),');
  execute v_src;
end
$patch$;

-- ---------------------------------------------------------------------------
-- 3. automation_unscheduled(): enabled + scheduled + no cron = runs nothing.
-- ---------------------------------------------------------------------------
create or replace function public.automation_unscheduled()
returns jsonb
language sql stable security definer
set search_path to 'public', 'pg_temp'
as $$
  select coalesce(jsonb_agg(a.slug order by a.slug), '[]'::jsonb)
  from public.admin_automations a
  where a.enabled
    and a.schedule is not null
    and coalesce(a.action->>'type', '') in ('cron', 'rpc')
    and not exists (select 1 from cron.job j
                     where j.jobname = coalesce(a.action->>'jobname', a.slug)
                        or j.command ilike '%' || a.slug || '%')
    -- The email dispatchers are fired by email_dispatch_tick, not by their own
    -- cron (99991797107108). Exempt only while that tick exists.
    and not (a.slug like 'email\_%' and exists (select 1 from cron.job j
                                                 where j.jobname = 'email_dispatch_tick' and j.active))
$$;
revoke all on function public.automation_unscheduled() from public, anon, authenticated;
grant execute on function public.automation_unscheduled() to service_role;

do $verify$
declare
  v_src text := regexp_replace(pg_get_functiondef('public.event_geo_derivation_signals()'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
begin
  if position('retracted_coords' in v_src) = 0 or position('and not retracted' in v_src) = 0 then
    raise exception 'P1 failed: event_geo_derivation_signals still counts retracted rows as stuck';
  end if;
  if not exists (select 1 from cron.job where jobname = 'health_signal_snapshot_refresh' and active) then
    raise exception 'P2 failed: snapshot refresher is not scheduled';
  end if;
  if (public.event_geo_derivation_signals() ->> 'probe_ok')::boolean is not true then
    raise exception 'P3 failed: patched event_geo_derivation_signals does not execute';
  end if;
end
$verify$;
