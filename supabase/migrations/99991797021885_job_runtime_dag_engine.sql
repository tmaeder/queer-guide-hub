-- Next family on the job runtime: the DAG engine's two scheduled entry points.
--
--   workflow_dispatcher_1min   workflow-dispatcher  every minute  {"action":"dispatch"}
--   lavenderatlas_weekly_sync  pipeline-executor    Mondays       starts the lavenderatlas DAG
--
-- workflow_dispatcher_1min is the ONLY consumer of the pipeline_steps queue,
-- i.e. the stepper for every DAG (see the 2026-08-25 auto-pause outage in
-- CLAUDE.md). Measured since 2026-12-08: 5,564 runs, 40 partial, none error;
-- 35 partials were pg_cron startup timeouts and 5 were pg_net giving up at the
-- command's 55 s, so a dispatch nearly always ends inside its minute.
--
-- Three things change for it, and each is deliberate:
--   1. Priority 10, like the every-minute scanners, so daily work due in the
--      same tick cannot hold the stepper back.
--   2. A firing while the previous dispatch is still open is skipped and
--      recorded as a skip. pg_net would post again and run two dispatchers
--      side by side. pgmq's visibility timeout made that safe, not necessary;
--      with dispatches ending inside the minute the skip almost never fires.
--   3. Its outcome comes from the dispatcher's own answer instead of the
--      reaper. The 2026-08-25 outage hid behind a reaper reading 200s.
-- The timeout stays 55 s: past it the run closes 'partial', as a pg_net
-- timeout did, and the next firing proceeds.
--
-- Both functions gate on requireInternalOrAdmin (checked by
-- _tests/job-runtime-targets-accept-internal-secret.test.ts).
--
-- ROLLBACK: select public.job_runtime_revert_automation('<slug>');

do $adopt$
declare
  r record;
  v_out text;
begin
  for r in
    select * from (values
      ('workflow_dispatcher_1min',  'workflow-dispatcher', 10),
      ('lavenderatlas_weekly_sync', 'pipeline-executor',   null)
    ) as t(slug, fn, prio)
  loop
    v_out := public.job_runtime_adopt_invoke_automation(r.slug, r.fn);
    raise notice '% -> %', r.slug, v_out;
    if r.prio is not null then
      update public.admin_automations
      set action = jsonb_set(action, '{job,priority}', to_jsonb(r.prio))
      where slug = r.slug and action ? 'job';
    end if;
  end loop;
end
$adopt$;

-- Postconditions over END STATE, so a re-run or a concurrent edit composes.
do $verify$
declare
  v_bad text;
begin
  -- P1: each adopted row is scheduled as an enqueue, keeps its rollback input
  -- and points at its function with an object body; the dispatcher carries
  -- its priority.
  select string_agg(a.slug, ', ') into v_bad
  from public.admin_automations a
  join (values
      ('workflow_dispatcher_1min',  'workflow-dispatcher'),
      ('lavenderatlas_weekly_sync', 'pipeline-executor')
    ) as t(slug, fn) on t.slug = a.slug
  left join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
  where a.action ? 'job'
    and (
      a.action->>'command' <> 'select public.job_enqueue_automation(' || quote_literal(a.slug) || ')'
      or not (a.action ? 'legacy_command')
      or a.action->'job'->>'function' is distinct from t.fn
      or jsonb_typeof(a.action->'job'->'body') <> 'object'
      or (a.slug = 'workflow_dispatcher_1min'
          and coalesce((a.action->'job'->>'priority')::integer, 100) <> 10)
      or (a.enabled and (j.jobid is null or j.command <> a.action->>'command'))
    );
  if v_bad is not null then
    raise exception 'P1 failed: DAG engine automations not in their adopted state: %', v_bad;
  end if;

  -- P2: the dispatcher is asked to dispatch. Any other action would leave the
  -- pipeline_steps queue undrained while every run reads success.
  select string_agg(a.slug, ', ') into v_bad
  from public.admin_automations a
  where a.slug = 'workflow_dispatcher_1min' and a.action ? 'job'
    and a.action->'job'->'body'->>'action' is distinct from 'dispatch';
  if v_bad is not null then
    raise exception 'P2 failed: the dispatcher is not asked to dispatch: %', v_bad;
  end if;
end
$verify$;
