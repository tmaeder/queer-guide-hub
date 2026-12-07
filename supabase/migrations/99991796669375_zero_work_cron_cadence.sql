-- Slow down crons that do no work.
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
-- The three timing-out jobs this PR first covered (source_quality_alerts,
-- refresh_source_reliability, marketplace_quality_completion_supervisor) are
-- fixed by 99991796667932_timing_out_crons_fit_their_budget, which landed
-- first; they are deliberately not touched here.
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
      ('pipeline_dlq_consumer',                     '3-59/15 * * * *')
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
      ('pipeline_dlq_consumer',                     '3-59/15 * * * *')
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

end
$verify$;
