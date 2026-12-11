-- Next on the job runtime: review_jev (review-automation, every 5 minutes).
--
-- Its cron passed the run row's own id in the body (run_id, read from
-- private.admin_automation_run_contexts inside a DO block), and
-- review-automation closes that row itself with its own status, counts and
-- reason. The adopt function refuses a non-literal body, so this is a hand
-- adoption with the fixed body {"batch":8,"dry_run":false}.
--
-- review-automation now takes the run id from job-runner's
-- X-Automation-Run-Id header when the body has none (review-automation/
-- run-id.ts). It keeps closing the row itself; job_finish closes a run row
-- only while finished_at is null, so the function's richer outcome is kept and
-- job_finish fills in only when the function never reached its own update.
--
-- Measured since 2026-12-08: 1,112 runs, 1 partial, 4 errors.
--
-- ROLLBACK: select public.job_runtime_revert_automation('review_jev');

do $adopt$
declare
  a       record;
  v_cmd   text;
  v_new   text := 'select public.job_enqueue_automation(''review_jev'')';
  v_tmo   text;
  v_jobid bigint;
begin
  select id, slug, action into a from public.admin_automations where slug = 'review_jev';
  if a.id is null then
    raise notice 'review_jev: no registry row';
    return;
  end if;
  if a.action ? 'job' then
    raise notice 'review_jev: already on the job runtime';
    return;
  end if;
  v_cmd := coalesce(a.action->>'command', '');
  if position('/functions/v1/review-automation''' in v_cmd) = 0
     or position('''batch'',8' in v_cmd) = 0
     or position('''dry_run'',false' in v_cmd) = 0
     or position('''run_id'',v_run_id' in v_cmd) = 0
     or (length(v_cmd) - length(replace(lower(v_cmd), 'http_post', ''))) / length('http_post') <> 1 then
    raise notice 'review_jev: command is not the expected single dispatch; not adopted';
    return;
  end if;
  v_tmo := substring(v_cmd from $re$timeout_milliseconds\s*:=\s*([0-9]+)$re$);

  update public.admin_automations
  set action = action || jsonb_build_object(
        'legacy_command', v_cmd,
        'command', v_new,
        'job', jsonb_build_object(
          'kind', 'invoke_function',
          'function', 'review-automation',
          'body', jsonb_build_object('batch', 8, 'dry_run', false),
          'timeout_ms', coalesce(v_tmo::integer, 240000)))
  where id = a.id;

  select jobid into v_jobid from cron.job where jobname = coalesce(a.action->>'jobname', a.slug);
  if v_jobid is not null then
    perform cron.alter_job(v_jobid, command => v_new);
  end if;
end
$adopt$;

do $verify$
declare
  v_bad text;
begin
  -- P1: adopted state, and never a dry run: review_jev applies decisions.
  select string_agg(a.slug, ', ') into v_bad
  from public.admin_automations a
  left join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
  where a.slug = 'review_jev' and a.action ? 'job'
    and (
      a.action->>'command' <> 'select public.job_enqueue_automation(''review_jev'')'
      or not (a.action ? 'legacy_command')
      or a.action->'job'->>'function' is distinct from 'review-automation'
      or a.action->'job'->'body'->'dry_run' is distinct from 'false'::jsonb
      or a.action->'job'->'body' ? 'run_id'
      or (a.enabled and (j.jobid is null or j.command <> a.action->>'command'))
    );
  if v_bad is not null then
    raise exception 'P1 failed: review_jev not in its adopted state: %', v_bad;
  end if;
end
$verify$;
