-- job_claim: do not run a queued job whose automation has been disabled.
--
-- job_enqueue_automation() returns without a job when the registry row is
-- disabled, but job_claim never looked: a job queued before the disable still
-- ran afterwards. Disabling an automation (the documented kill switch) did not
-- stop work already in the queue.
--
-- Now, on each claim, queued jobs of a disabled automation close `partial`
-- with the reason recorded, and their open run row closes `partial` too.
-- `partial` never counts toward consecutive_failures. Nothing is lost: an
-- automation job is one firing, and the next firing after re-enabling enqueues
-- a fresh one. The per-automation dedupe key allows one open job, so a
-- re-enable can never release a backlog. Direct jobs (no automation_id) are
-- untouched; their emitters check their own enabled flag.
--
-- Rollback: remove the loop (restore job_claim from 99991797169394).

do $patch$
declare
  v_src text;
  a1 constant text := E'  select greatest(0, coalesce(p_max_running, 12) - count(*))::integer into v_free';
  b1 constant text :=
       E'  -- Queued jobs of an automation disabled after they were enqueued.\n'
    || E'  for r in\n'
    || E'    select j.id, j.automation_run_id\n'
    || E'    from public.runtime_jobs j\n'
    || E'    join public.admin_automations a on a.id = j.automation_id\n'
    || E'    where j.status = \'queued\' and not a.enabled\n'
    || E'    for update of j skip locked\n'
    || E'  loop\n'
    || E'    update public.runtime_jobs\n'
    || E'    set status = \'partial\', finished_at = now(),\n'
    || E'        last_error = \'automation disabled before the job ran; not run\'\n'
    || E'    where id = r.id;\n'
    || E'\n'
    || E'    update public.admin_automation_runs\n'
    || E'    set status = \'partial\', finished_at = now(),\n'
    || E'        error = \'automation disabled before the job ran; not run\',\n'
    || E'        summary = coalesce(summary, \'{}\'::jsonb) || jsonb_build_object(\'skipped_disabled\', true)\n'
    || E'    where id = r.automation_run_id and finished_at is null;\n'
    || E'  end loop;\n'
    || E'\n'
    || a1;
  n int;
begin
  -- functiondef-assert-ok: anchor counts and the patched-marker check must run on the same raw source that replace() rewrites and executes; stripping comments could make them disagree.
  select pg_get_functiondef('public.job_claim(text,integer,integer)'::regprocedure) into v_src;
  if position('automation disabled before the job ran' in v_src) > 0 then
    raise notice 'job_claim already skips disabled automations; skipping';
    return;
  end if;
  n := (length(v_src) - length(replace(v_src, a1, ''))) / length(a1);
  if n <> 1 then raise exception 'job_claim: anchor matched % times', n; end if;
  execute replace(v_src, a1, b1);
end
$patch$;

-- Re-assert the runtime grant. Production already has exactly this; a database
-- restored from a schema dump can come back with the default PUBLIC execute.
revoke all on function public.job_claim(text, integer, integer) from public, anon, authenticated;
grant execute on function public.job_claim(text, integer, integer) to service_role;

do $verify$
begin
  if position('not a.enabled' in (select prosrc from pg_proc
       where oid = 'public.job_claim(text,integer,integer)'::regprocedure)) = 0 then
    raise exception 'job_claim was not patched';
  end if;
  if has_function_privilege('anon', 'public.job_claim(text,integer,integer)', 'execute')
     or has_function_privilege('authenticated', 'public.job_claim(text,integer,integer)', 'execute') then
    raise exception 'job_claim is callable by anon/authenticated';
  end if;
end
$verify$;
