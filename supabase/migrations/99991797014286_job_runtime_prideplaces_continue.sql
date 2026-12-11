-- Fourth step on the job runtime: prideplaces_scan_continue.
--
-- A Pride Places scan is started weekly by prideplaces_weekly_sync (on the
-- runtime since 99991797014285) and then advanced every minute, a few
-- businesses at a time, until it completes; the last completed scans took up
-- to about four hours. The legacy command posts once per running scan row whose
-- lease is free, with that row's run_id in the body, and posts nothing when no
-- scan is running. That is not one fixed call, so the adopt function refuses it.
--
-- WHAT THIS ADDS: action.job.body_fn. It names a public function
-- job_body_*() returning jsonb, merged over the static action.job.body on each
-- firing. NULL means there is nothing to do: no job and no run row, the same
-- as the conditional post issuing no request. Only names matching
-- ^job_body_[a-z0-9_]{1,54}$ are called, and only through format('%I'), so a
-- registry edit cannot run arbitrary SQL here.
--
-- job_body_prideplaces_continue() picks the OLDEST running scan whose lease is
-- free. The legacy command posted for every such row in the same minute; in
-- practice one scan runs at a time (5 scans on record, none overlapping), and
-- a second would wait for the first.
--
-- job_enqueue_automation is restated whole below; the only changes against
-- 99991797004762 are three declarations, the body_fn block, and 'body' reading
-- v_body.
--
-- ROLLBACK: select public.job_runtime_revert_automation('prideplaces_scan_continue');

create or replace function public.job_enqueue_automation(p_slug text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  a        record;
  v_spec   jsonb;
  v_kind   text;
  v_job_id bigint;
  v_run_id bigint;
  v_timeout_ms integer;
  v_lease  integer;
  v_body   jsonb;
  v_fn     text;
  v_extra  jsonb;
begin
  select id, slug, enabled, action into a
  from public.admin_automations where slug = p_slug;

  if a.id is null then
    raise exception 'job_enqueue_automation: no automation %', p_slug using errcode = '22023';
  end if;

  -- The registry is the kill switch. A disabled row keeps its cron until the
  -- nightly reconciler, so it must stop HERE.
  if not a.enabled then
    return null;
  end if;

  v_spec := a.action->'job';
  if v_spec is null or jsonb_typeof(v_spec) <> 'object' then
    raise exception 'job_enqueue_automation: % has no action.job spec', p_slug using errcode = '22023';
  end if;
  v_kind := v_spec->>'kind';

  -- Optional per-firing body: action.job.body_fn names a public function
  -- 'job_body_*()' returning jsonb, merged over the static body. NULL means
  -- there is nothing to do this firing: no job and no run row, as a
  -- conditional pg_net post would issue no request.
  v_body := coalesce(v_spec->'body', '{}'::jsonb);
  v_fn := v_spec->>'body_fn';
  if v_fn is not null then
    if v_fn !~ '^job_body_[a-z0-9_]{1,54}$' then
      raise exception 'job_enqueue_automation: % names a body_fn outside job_body_*', p_slug
        using errcode = '22023';
    end if;
    execute format('select public.%I()', v_fn) into v_extra;
    if v_extra is null then
      return null;
    end if;
    v_body := v_body || v_extra;
  end if;

  v_timeout_ms := least(greatest(coalesce((v_spec->>'timeout_ms')::integer, 120000), 5000), 600000);
  -- The lease outlives the call by two minutes, so a slow but healthy target is
  -- never reclaimed while it is still being awaited.
  v_lease := least(greatest(v_timeout_ms / 1000 + 120, 30), 3600);

  insert into public.runtime_jobs
    (kind, automation_id, dedupe_key, payload, max_attempts, lease_seconds, priority)
  values (
    v_kind, a.id, 'automation:' || a.slug,
    jsonb_build_object(
      'function',   v_spec->>'function',
      'body',       v_body,
      'timeout_ms', v_timeout_ms
    ),
    least(greatest(coalesce((v_spec->>'max_attempts')::integer, 1), 1), 10),
    v_lease,
    coalesce((v_spec->>'priority')::smallint, 100)
  )
  on conflict (dedupe_key) where status in ('queued', 'running') and dedupe_key is not null
  do nothing
  returning id into v_job_id;

  if v_job_id is null then
    -- The previous firing has not finished. Record the skip (partial never
    -- touches consecutive_failures) instead of running the job twice.
    insert into public.admin_automation_runs
      (automation_id, automation_slug, status, started_at, finished_at, error, summary)
    values (
      a.id, a.slug, 'partial', now(), now(),
      'skipped: the previous run of this automation is still queued or running',
      jsonb_build_object('source', 'job_runtime', 'job_id', null, 'skipped', 'previous_still_open')
    );
    return null;
  end if;

  -- 'job_id' in the summary is what keeps admin_automation_reap_runs from
  -- closing this row as a zero-request no-op success.
  insert into public.admin_automation_runs
    (automation_id, automation_slug, status, started_at, summary)
  values (
    a.id, a.slug, 'running', now(),
    jsonb_build_object('source', 'job_runtime', 'job_id', v_job_id, 'function', v_spec->>'function')
  )
  returning id into v_run_id;

  update public.runtime_jobs set automation_run_id = v_run_id where id = v_job_id;
  return v_job_id;
end;
$$;

revoke all on function public.job_enqueue_automation(text) from public, anon, authenticated;
grant execute on function public.job_enqueue_automation(text) to service_role;

create or replace function public.job_body_prideplaces_continue()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('run_id', r.id)
  from public.prideplaces_scan_runs r
  where r.status = 'running'
    and (r.lease_until is null or r.lease_until < now())
  order by r.created_at, r.id
  limit 1
$$;

revoke all on function public.job_body_prideplaces_continue() from public, anon, authenticated;
grant execute on function public.job_body_prideplaces_continue() to service_role;

-- Adopt, only if the live command is still the shape described above.
do $adopt$
declare
  a       record;
  v_new   text := 'select public.job_enqueue_automation(''prideplaces_scan_continue'')';
  v_cmd   text;
  v_jobid bigint;
begin
  select id, slug, action into a
  from public.admin_automations where slug = 'prideplaces_scan_continue';
  if a.id is null then
    raise notice 'prideplaces_scan_continue: no registry row';
    return;
  end if;
  if a.action ? 'job' then
    raise notice 'prideplaces_scan_continue: already on the job runtime';
    return;
  end if;
  v_cmd := coalesce(a.action->>'command', '');
  if position('/functions/v1/source-prideplaces''' in v_cmd) = 0
     or position('prideplaces_scan_runs' in v_cmd) = 0
     or position('''continue''' in v_cmd) = 0 then
    raise notice 'prideplaces_scan_continue: command is not the expected continuation; not adopted';
    return;
  end if;

  update public.admin_automations
  set action = action || jsonb_build_object(
        'legacy_command', v_cmd,
        'command', v_new,
        'job', jsonb_build_object(
          'kind', 'invoke_function',
          'function', 'source-prideplaces',
          'body', jsonb_build_object('action', 'continue', 'batch_size', 4),
          'body_fn', 'job_body_prideplaces_continue',
          'timeout_ms', coalesce(
            substring(v_cmd from $re$timeout_milliseconds\s*:=\s*([0-9]+)$re$)::integer,
            115000)))
  where id = a.id;

  select jobid into v_jobid from cron.job
  where jobname = coalesce(a.action->>'jobname', a.slug);
  if v_jobid is not null then
    perform cron.alter_job(v_jobid, command => v_new);
  end if;
end
$adopt$;

do $verify$
declare
  v_src text := regexp_replace(
    pg_get_functiondef('public.job_enqueue_automation(text)'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');
begin
  -- P1: body_fn is called only through the job_body_ prefix guard.
  if position('^job_body_[a-z0-9_]{1,54}$' in v_src) = 0
     or position('format(''select public.%I()'', v_fn)' in v_src) = 0 then
    raise exception 'P1 failed: job_enqueue_automation calls body_fn without its name guard';
  end if;

  -- P2: if adopted, the continuation is scheduled as an enqueue and keeps its rollback input.
  if exists (
    select 1 from public.admin_automations a
    left join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
    where a.slug = 'prideplaces_scan_continue' and a.action ? 'job'
      and (a.action->>'command' <> 'select public.job_enqueue_automation(''prideplaces_scan_continue'')'
           or not (a.action ? 'legacy_command')
           or a.action->'job'->>'body_fn' is distinct from 'job_body_prideplaces_continue'
           or (a.enabled and (j.jobid is null or j.command <> a.action->>'command')))
  ) then
    raise exception 'P2 failed: prideplaces_scan_continue is not in its adopted state';
  end if;

  -- P3: nobody but service_role can call the body function or the enqueue.
  if has_function_privilege('anon', 'public.job_body_prideplaces_continue()', 'execute')
     or has_function_privilege('authenticated', 'public.job_body_prideplaces_continue()', 'execute')
     or has_function_privilege('anon', 'public.job_enqueue_automation(text)', 'execute') then
    raise exception 'P3 failed: runtime functions are reachable from the browser';
  end if;
end
$verify$;
