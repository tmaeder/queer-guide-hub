-- job_runtime_signals: report the oldest due wait per priority.
--
-- check-pipeline-health fails when the oldest due runtime job has waited more
-- than 900 s. Since 99991797169394 job_claim ages waiting jobs by one step
-- per minute, so low-priority work is no longer starved but is still meant to
-- wait: a priority-150 translation job passes fresh priority-100 work after
-- ~50 minutes, a priority-200 geocode job after ~100. Measured on prod
-- 2026-12-13 15:40, after the aging fix drained the old backlog: everything at
-- priority 100 and below was current, and the check still failed on a
-- 1,760 s priority-150 wait, which is the intended behaviour.
--
-- This adds oldest_due_age_s_by_priority, an object of priority -> oldest
-- due wait in seconds, so the health script can hold each priority to its
-- own limit. oldest_due_age_s is kept unchanged for existing readers.
--
-- Patched in place from pg_get_functiondef with an exactly-once anchor.

do $patch$
declare
  v_def text;
  v_code text;
  v_from text := E'    ''running'', (select count(*) from public.runtime_jobs where status = ''running''),\n';
  v_to text := E'    ''oldest_due_age_s_by_priority'', (\n'
    || E'      select coalesce(jsonb_object_agg(q.priority::text, q.age_s), ''{}''::jsonb)\n'
    || E'      from (select priority, extract(epoch from now() - min(run_after))::integer age_s\n'
    || E'            from public.runtime_jobs\n'
    || E'            where status = ''queued'' and run_after <= now()\n'
    || E'            group by priority) q\n'
    || E'    ),\n'
    || E'    ''running'', (select count(*) from public.runtime_jobs where status = ''running''),\n';
  v_count int;
begin
  if to_regprocedure('public.job_runtime_signals()') is null then
    raise notice 'job_runtime_wait_by_priority: job_runtime_signals absent, skipped';
    return;
  end if;
  v_def := pg_get_functiondef('public.job_runtime_signals()'::regprocedure);
  v_code := regexp_replace(pg_get_functiondef('public.job_runtime_signals()'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');

  -- Already patched (re-run): nothing to do.
  if strpos(v_code, 'oldest_due_age_s_by_priority') > 0 then
    raise notice 'job_runtime_wait_by_priority: already patched';
    return;
  end if;

  v_count := (length(v_def) - length(replace(v_def, v_from, ''))) / length(v_from);
  if v_count <> 1 then
    raise exception 'job_runtime_wait_by_priority: anchor found % times', v_count;
  end if;

  execute replace(v_def, v_from, v_to);
end
$patch$;

do $verify$
declare
  v_code text;
  v_sig jsonb;
begin
  if to_regprocedure('public.job_runtime_signals()') is null then
    return;
  end if;
  v_code := regexp_replace(pg_get_functiondef('public.job_runtime_signals()'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');
  if strpos(v_code, '''oldest_due_age_s_by_priority''') = 0
     or strpos(v_code, '''oldest_due_age_s''') = 0
     or strpos(v_code, 'group by priority') = 0 then
    raise exception 'job_runtime_wait_by_priority: patched signals not present in the live definition';
  end if;
  v_sig := public.job_runtime_signals();
  if jsonb_typeof(v_sig->'oldest_due_age_s_by_priority') is distinct from 'object' then
    raise exception 'job_runtime_wait_by_priority: oldest_due_age_s_by_priority is not an object: %',
      v_sig->'oldest_due_age_s_by_priority';
  end if;
end
$verify$;
