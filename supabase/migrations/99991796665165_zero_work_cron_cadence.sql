-- Slow down crons that do no work, and stop three from timing out every run.
--
-- Measured on prod 2026-12-07 (cron.job_run_details, 24h): cron sessions used
-- ~422,000 s of DB time a day (~4.9 busy backends on max_parallel_workers=2),
-- and "job startup timeout" failures hit ~20 different jobs because the
-- schedule keeps more connections busy than the instance can start.
--
-- 1. HTTP jobs that run every minute and almost never find work
--    (successful runs over 7 days, runs that reported a non-zero count):
--
--      redirect_domain_provisioner       6,253 runs      0 with work
--      redirect_domain_instruction_mail  6,247 runs      0
--      redirect_webhooks_dispatch        6,248 runs      0
--      redirect_qr_assets_cleanup        6,208 runs      0
--      entity_location_completion        7,428 runs     19   (every 50 s)
--      organisation_description_pending  6,251 runs     41
--      event_description_pending         6,230 runs    264
--      organisation_description_editorial 3,093 runs     1   (every 2 min)
--      github_notifications_poller_5min  1,252 runs      0   (every 5 min)
--      pipeline_dlq_consumer             1,248 runs      0   (every 5 min)
--
--    Every run inserts an admin_automation_runs row and a request filing,
--    and admin_automation_reap has to close it later. These ten produce about
--    half of all run rows (~11k/day), which is the backlog the reaper was
--    timing out on. Every redirect_* table is empty (the feature has no
--    users yet), so those four also get a guard: the request is only sent
--    when the table their claim RPC reads has a row. A guard on an empty
--    table cannot skip real work.
--
-- 2. Three SQL jobs that time out on most runs, so their work rolls back:
--
--      source_quality_alerts     32 of 48 runs timed out (~114 s each).
--        It scans 30 days of ingestion_staging (the pipeline_quality_daily
--        view, twice). Its alert fingerprint is per WEEK and its input is
--        per DAY, so it runs once a day, in one scan, with a 290 s budget.
--        Measured single scan: 65 s.
--      refresh_source_reliability 9 of 24 hourly runs timed out. Its inputs
--        are 30-day windows; every 6 hours is fresh enough.
--      marketplace_quality_completion_supervisor 35 of 144 runs timed out
--        (~96 s each). It only ever moves other automations TOWARD their
--        final schedules, and all six already sit there. Hourly.
--
-- The registry is canonical: each admin_automations row is updated, and the
-- live cron job is aligned in the same statement with the wrapped command
-- admin_automation_effective_command() derives, so the nightly reconciler
-- finds nothing to change.

do $patch$
declare
  r record;
  v_cmd text;
  v_anchor constant text := 'AND length(secret.decrypted_secret)>0';
begin
  -- Guards on the four redirect dispatchers (registry command, exactly once).
  for r in
    select * from (values
      ('redirect_domain_provisioner',      'redirect_domain_jobs'),
      ('redirect_domain_instruction_mail', 'redirect_domain_instruction_mail'),
      ('redirect_webhooks_dispatch',       'redirect_webhook_deliveries'),
      ('redirect_qr_assets_cleanup',       'redirect_qr_assets')
    ) as v(slug, tbl)
  loop
    select action->>'command' into v_cmd
      from public.admin_automations where slug = r.slug;
    continue when v_cmd is null;
    continue when position('EXISTS (SELECT 1 FROM public.' || r.tbl || ')' in v_cmd) > 0;
    if (length(v_cmd) - length(replace(v_cmd, v_anchor, ''))) / length(v_anchor) <> 1 then
      raise exception 'guard anchor not found exactly once for %', r.slug;
    end if;
    update public.admin_automations
       set action = jsonb_set(action, '{command}', to_jsonb(replace(v_cmd, v_anchor,
             v_anchor || ' AND EXISTS (SELECT 1 FROM public.' || r.tbl || ')'))),
           updated_at = now()
     where slug = r.slug;
  end loop;

  -- source_quality_alerts: give the once-a-day run room to finish.
  update public.admin_automations
     set action = jsonb_set(action, '{command}',
           to_jsonb('SET statement_timeout = ''290s''; SELECT public.generate_source_quality_alerts();'::text)),
         updated_at = now()
   where slug = 'source_quality_alerts'
     and action->>'command' is distinct from
         'SET statement_timeout = ''290s''; SELECT public.generate_source_quality_alerts();';

  -- Schedules, then align each live job with the registry.
  for r in
    select * from (values
      ('redirect_domain_provisioner',               '*/5 * * * *'),
      ('redirect_domain_instruction_mail',          '*/5 * * * *'),
      ('redirect_webhooks_dispatch',                '*/5 * * * *'),
      ('redirect_qr_assets_cleanup',                '13 * * * *'),
      ('entity_location_completion',                '*/5 * * * *'),
      ('organisation_description_pending',          '*/5 * * * *'),
      ('event_description_pending',                 '*/5 * * * *'),
      ('organisation_description_editorial',        '*/15 * * * *'),
      ('github_notifications_poller_5min',          '4-59/15 * * * *'),
      ('pipeline_dlq_consumer',                     '3-59/15 * * * *'),
      ('source_quality_alerts',                     '35 5 * * *'),
      ('refresh_source_reliability',                '17 */6 * * *'),
      ('marketplace_quality_completion_supervisor', '8 * * * *')
    ) as v(slug, sched)
  loop
    update public.admin_automations
       set schedule = r.sched, updated_at = now()
     where slug = r.slug and schedule is distinct from r.sched;

    perform cron.alter_job(
              j.jobid,
              schedule => r.sched,
              command  => public.admin_automation_effective_command(a.slug, a.action->>'command'))
       from public.admin_automations a
       join cron.job j on j.jobname = a.action->>'jobname'
      where a.slug = r.slug
        and a.enabled
        and (j.schedule is distinct from r.sched
             or j.command is distinct from
                public.admin_automation_effective_command(a.slug, a.action->>'command'));
  end loop;
end
$patch$;

-- One scan of ingestion_staging instead of two over a 90-day view.
-- Same output: per-day p50 per (entity_type, source), median of those over
-- the last 7 days vs days 8..30, alert at a drop of 15 points or more.
create or replace function public.generate_source_quality_alerts()
returns integer
language plpgsql
set search_path to 'public'
as $function$
declare
  v_count int := 0;
  rec record;
begin
  for rec in
    with daily as (
      select (date_trunc('day', created_at))::date as day, entity_type, source_name,
             count(*)::int as n,
             percentile_cont(0.50) within group (
               order by ((enriched_data->>'quality_score')::numeric)::double precision) as score_p50
        from public.ingestion_staging
       where created_at >= current_date - 30
         and enriched_data ? 'quality_score'
       group by 1, 2, 3
    ),
    recent as (
      select entity_type, source_name,
             percentile_cont(0.50) within group (order by score_p50) as p50_recent,
             sum(n)::int as n_recent
        from daily
       where day >= current_date - 7
       group by 1, 2
      having sum(n) >= 50
    ),
    baseline as (
      select entity_type, source_name,
             percentile_cont(0.50) within group (order by score_p50) as p50_baseline,
             sum(n)::int as n_baseline
        from daily
       where day < current_date - 8
       group by 1, 2
      having sum(n) >= 50
    )
    select rt.entity_type, rt.source_name, rt.p50_recent, b.p50_baseline,
           (b.p50_baseline - rt.p50_recent) as drop_points,
           rt.n_recent, b.n_baseline
      from recent rt
      join baseline b using (entity_type, source_name)
     where (b.p50_baseline - rt.p50_recent) >= 15
  loop
    insert into public.data_ops_alerts(alert_kind, severity, source_slug, detail, fingerprint)
    values (
      'source_quality_drop',
      case when rec.drop_points >= 25 then 'error' else 'warn' end,
      rec.source_name,
      jsonb_build_object(
        'entity_type', rec.entity_type,
        'p50_recent', rec.p50_recent,
        'p50_baseline', rec.p50_baseline,
        'drop_points', rec.drop_points,
        'n_recent', rec.n_recent,
        'n_baseline', rec.n_baseline
      ),
      'qdrop:' || rec.source_name || ':' || rec.entity_type
        || ':' || to_char(date_trunc('week', now()), 'IYYY-IW')
    )
    on conflict (fingerprint) where acked_at is null do nothing;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$function$;

do $verify$
declare v_bad int;
begin
  -- A fresh database may carry neither row; only an existing row that still
  -- holds another schedule, or a live job out of step with it, fails.
  select count(*) into v_bad
    from (values
      ('redirect_domain_provisioner',               '*/5 * * * *'),
      ('redirect_domain_instruction_mail',          '*/5 * * * *'),
      ('redirect_webhooks_dispatch',                '*/5 * * * *'),
      ('redirect_qr_assets_cleanup',                '13 * * * *'),
      ('entity_location_completion',                '*/5 * * * *'),
      ('organisation_description_pending',          '*/5 * * * *'),
      ('event_description_pending',                 '*/5 * * * *'),
      ('organisation_description_editorial',        '*/15 * * * *'),
      ('github_notifications_poller_5min',          '4-59/15 * * * *'),
      ('pipeline_dlq_consumer',                     '3-59/15 * * * *'),
      ('source_quality_alerts',                     '35 5 * * *'),
      ('refresh_source_reliability',                '17 */6 * * *'),
      ('marketplace_quality_completion_supervisor', '8 * * * *')
    ) as v(slug, sched)
    join public.admin_automations a on a.slug = v.slug
    left join cron.job j on j.jobname = a.action->>'jobname'
   where a.schedule is distinct from v.sched
      or (a.enabled and j.jobid is not null and (
            j.schedule is distinct from v.sched
         or j.command is distinct from
            public.admin_automation_effective_command(a.slug, a.action->>'command')));
  if v_bad <> 0 then
    raise exception 'zero-work cron cadence: % automation(s) not aligned', v_bad;
  end if;

  -- The guards must still send the request, i.e. the http_post survived.
  select count(*) into v_bad
    from public.admin_automations a
   where a.slug in ('redirect_domain_provisioner','redirect_domain_instruction_mail',
                    'redirect_webhooks_dispatch','redirect_qr_assets_cleanup')
     and (position('net.http_post' in a.action->>'command') = 0
       or position('AND EXISTS (SELECT 1 FROM public.redirect_' in a.action->>'command') = 0);
  if v_bad <> 0 then
    raise exception 'zero-work cron cadence: % redirect guard(s) missing', v_bad;
  end if;

  if position('created_at >= current_date - 30'
              in regexp_replace(pg_get_functiondef('public.generate_source_quality_alerts()'::regprocedure),
                                '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'generate_source_quality_alerts single-scan body not applied';
  end if;
end
$verify$;
