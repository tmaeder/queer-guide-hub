-- Job runtime: one queue, one runner, one record per run.
--
-- WHY. A scheduled edge-function job today crosses four layers: the registry
-- row (admin_automations) -> pg_cron -> pg_net http_post -> the edge function.
-- None of them knows the outcome. pg_cron reports "succeeded" the moment the
-- request is ENQUEUED; the response lands in net._http_response (~6h retention,
-- request ids reissued since 2026-10-12) and a */5 reaper has to match it back
-- by request id inside a time window. Measured on the 14 ev_fill_* event
-- sources over the 14 days before this migration: 1 run in 5 closed 'partial'
-- (outcome unknown), and the recorded duration averaged ~5.7 HOURS because the
-- run is closed when the reaper gets to it, not when the work ends.
--
-- WHAT. A job runtime that removes the HTTP fire-and-forget hop:
--
--   pg_cron  ->  job_enqueue_automation(slug)        (pure SQL, exact)
--   runner   ->  job_claim() ... call the function and WAIT ... job_finish()
--
-- The runner (edge function `job-runner`) awaits the target's response, so the
-- outcome, the duration and the counts are known when the work ends and are
-- written straight onto the admin_automation_runs row the enqueue created.
-- That row's existing BEFORE trigger keeps doing consecutive_failures and
-- auto-pause exactly as before, so the admin console, the health script and
-- the auto-pause net see the runtime's runs with no change on their side.
--
-- HOW IT COMPOSES WITH THE EXISTING TRACKING (each point measured on the live
-- function bodies before writing this):
--   * admin_automation_effective_command() wraps only commands that call
--     net.http_post or a tracked caller. `select public.job_enqueue_automation(..)`
--     is neither, so it is scheduled verbatim and never wrapped.
--   * admin_automation_project_cron_runs() treats an unwrapped command as pure
--     SQL and first tries to LINK the cron run to a run row started within
--     +-5s of it. The enqueue writes that row in the same transaction, so the
--     projector links to it instead of manufacturing a sampled success (which
--     would reset consecutive_failures while the real job is still running).
--   * admin_automation_reap_runs() closes any 'running' row with zero filed
--     HTTP requests as a no-op SUCCESS after 120s. A runtime run is exactly
--     that shape while its job is queued, so the reaper is taught to skip rows
--     whose summary carries 'job_id' -- the same exclusion it already has for
--     'pipeline_run_id'. Patched by exactly-once string replacement on the live
--     definition, never restated.
--
-- FAILURE SEMANTICS (the same rules the reaper encodes, in one place):
--   * a result the worker never reported (lease expired) is 'partial', never
--     'error' -- absence of evidence must not auto-pause a job;
--   * a reclaimed job's late report is kept on the job row for audit and does
--     not overwrite the outcome already recorded;
--   * a schedule firing while the previous run of the same automation is still
--     queued or running is recorded as a skipped 'partial', not run twice.
--
-- KILL SWITCH: admin_automations.enabled, as for every automation. A disabled
-- row's enqueue returns null without creating a job, so it stops on the next
-- firing rather than at the 05:10 reconciler.

-- ---------------------------------------------------------------------------
-- 1. The queue
-- ---------------------------------------------------------------------------
create table if not exists public.runtime_jobs (
  id                bigint generated always as identity primary key,
  kind              text not null check (kind in ('invoke_function')),
  automation_id     uuid references public.admin_automations(id) on delete set null,
  automation_run_id bigint references public.admin_automation_runs(id) on delete set null,
  dedupe_key        text,
  payload           jsonb not null default '{}'::jsonb,
  status            text not null default 'queued'
                    check (status in ('queued', 'running', 'succeeded', 'failed', 'partial')),
  priority          smallint not null default 100,
  run_after         timestamptz not null default now(),
  attempts          integer not null default 0,
  max_attempts      integer not null default 1 check (max_attempts between 1 and 10),
  lease_seconds     integer not null default 600 check (lease_seconds between 30 and 3600),
  lease_until       timestamptz,
  locked_by         text,
  items_examined    integer,
  items_changed     integer,
  duration_ms       integer,
  result            jsonb,
  last_error        text,
  created_at        timestamptz not null default now(),
  started_at        timestamptz,
  finished_at       timestamptz,
  -- The runner builds the URL from SUPABASE_URL + this name and sends the
  -- internal secret with it, so the name is the only thing a payload decides.
  -- It can never point at another host.
  constraint runtime_jobs_function_name check (
    kind <> 'invoke_function'
    or coalesce(payload->>'function', '') ~ '^[a-z0-9][a-z0-9-]{1,62}$'
  )
);

comment on table public.runtime_jobs is
  'Job runtime queue. Written by job_enqueue_automation (pg_cron), claimed and '
  'finished by the job-runner edge function. One row per execution; finished '
  'rows are pruned after 30 days by job_claim. See docs/architecture/job-runtime.md.';

create unique index if not exists runtime_jobs_dedupe_open
  on public.runtime_jobs (dedupe_key)
  where status in ('queued', 'running') and dedupe_key is not null;
create index if not exists runtime_jobs_claim_idx
  on public.runtime_jobs (priority, id) where status = 'queued';
create index if not exists runtime_jobs_lease_idx
  on public.runtime_jobs (lease_until) where status = 'running';
create index if not exists runtime_jobs_finished_idx
  on public.runtime_jobs (finished_at) where finished_at is not null;
create index if not exists runtime_jobs_automation_idx
  on public.runtime_jobs (automation_id, id desc);

alter table public.runtime_jobs enable row level security;
-- New relations in this project's public schema get default grants for anon
-- and authenticated; take them back. Admins may read; nobody writes except the
-- service role and the definer functions below.
revoke all on public.runtime_jobs from public, anon, authenticated;
grant select on public.runtime_jobs to authenticated;
grant all on public.runtime_jobs to service_role;
drop policy if exists runtime_jobs_admin_read on public.runtime_jobs;
create policy runtime_jobs_admin_read on public.runtime_jobs
  for select to authenticated
  using (public.has_role_jwt('admin'::public.app_role));

-- ---------------------------------------------------------------------------
-- 2. Enqueue from a schedule
-- ---------------------------------------------------------------------------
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
      'body',       coalesce(v_spec->'body', '{}'::jsonb),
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

-- ---------------------------------------------------------------------------
-- 3. Claim (also expires leases and prunes)
-- ---------------------------------------------------------------------------
create or replace function public.job_claim(
  p_worker      text,
  p_limit       integer default 4,
  p_max_running integer default 12
)
returns setof public.runtime_jobs
language plpgsql
security definer
set search_path = ''
as $$
declare
  r      record;
  v_free integer;
begin
  if coalesce(btrim(p_worker), '') = '' then
    raise exception 'job_claim: worker id required' using errcode = '22023';
  end if;

  -- One claimer at a time keeps the running cap exact. Claims are short.
  perform pg_advisory_xact_lock(hashtextextended('runtime_jobs_claim', 0));

  -- Leases that ran out: the worker died or the platform killed it.
  for r in
    select id, attempts, max_attempts, automation_run_id
    from public.runtime_jobs
    where status = 'running' and lease_until < now()
    for update skip locked
  loop
    if r.attempts < r.max_attempts then
      update public.runtime_jobs
      set status = 'queued', lease_until = null, locked_by = null,
          run_after = now(), last_error = 'lease expired; requeued'
      where id = r.id;
    else
      update public.runtime_jobs
      set status = 'partial', finished_at = now(), lease_until = null,
          last_error = 'lease expired before the worker reported - outcome unknown'
      where id = r.id;

      update public.admin_automation_runs
      set status = 'partial', finished_at = now(),
          error = 'job lease expired before the worker reported - outcome unknown',
          summary = coalesce(summary, '{}'::jsonb)
                    || jsonb_build_object('unverifiable', true, 'lease_expired', true)
      where id = r.automation_run_id and finished_at is null;
    end if;
  end loop;

  delete from public.runtime_jobs
  where id in (
    select id from public.runtime_jobs
    where finished_at < now() - interval '30 days'
    order by finished_at
    limit 500
  );

  select greatest(0, coalesce(p_max_running, 12) - count(*))::integer into v_free
  from public.runtime_jobs where status = 'running';

  return query
  with c as (
    select id from public.runtime_jobs
    where status = 'queued' and run_after <= now()
    order by priority, id
    limit least(greatest(coalesce(p_limit, 0), 0), v_free, 50)
    for update skip locked
  )
  update public.runtime_jobs j
  set status = 'running',
      attempts = j.attempts + 1,
      locked_by = p_worker,
      started_at = now(),
      lease_until = now() + make_interval(secs => j.lease_seconds),
      last_error = null
  from c
  where j.id = c.id
  returning j.*;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Finish
-- ---------------------------------------------------------------------------
create or replace function public.job_finish(
  p_id          bigint,
  p_worker      text,
  p_status      text,
  p_result      jsonb   default null,
  p_error       text    default null,
  p_examined    integer default null,
  p_changed     integer default null,
  p_duration_ms integer default null,
  p_retry       boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  j          public.runtime_jobs%rowtype;
  v_run_status text;
  v_result   jsonb := case when p_result is null then null
                           when length(p_result::text) > 8000
                             then jsonb_build_object('truncated', true, 'head', left(p_result::text, 8000))
                           else p_result end;
begin
  if p_status not in ('succeeded', 'failed', 'partial') then
    raise exception 'job_finish: bad status %', p_status using errcode = '22023';
  end if;

  select * into j from public.runtime_jobs where id = p_id for update;
  if not found then
    return jsonb_build_object('finished', false, 'reason', 'not_found');
  end if;

  -- The lease expired and the job was reclaimed or closed. Keep the late report
  -- as evidence, but never overwrite an outcome that has already been recorded.
  if j.status <> 'running' or j.locked_by is distinct from p_worker then
    update public.runtime_jobs
    set result = coalesce(result, '{}'::jsonb) || jsonb_build_object(
          'late_report', jsonb_build_object(
            'worker', p_worker, 'status', p_status, 'error', left(p_error, 2000),
            'at', now(), 'result', v_result))
    where id = p_id;
    return jsonb_build_object('finished', false, 'reason', 'not_owner', 'status', j.status);
  end if;

  if p_status = 'failed' and p_retry and j.attempts < j.max_attempts then
    update public.runtime_jobs
    set status = 'queued', lease_until = null, locked_by = null,
        run_after = now() + make_interval(secs => 60 * power(2, j.attempts - 1)::integer),
        last_error = left(p_error, 4000), result = v_result
    where id = p_id;
    return jsonb_build_object('finished', false, 'requeued', true, 'attempts', j.attempts);
  end if;

  update public.runtime_jobs
  set status = p_status, finished_at = now(), lease_until = null,
      items_examined = p_examined, items_changed = p_changed,
      duration_ms = p_duration_ms, result = v_result,
      last_error = left(p_error, 4000)
  where id = p_id;

  v_run_status := case p_status when 'succeeded' then 'success'
                                when 'failed'    then 'error'
                                else 'partial' end;

  -- This UPDATE is what fires admin_automation_runs_after_finish, i.e. the
  -- existing consecutive_failures / auto-pause logic. Nothing else changes.
  update public.admin_automation_runs
  set status = v_run_status,
      finished_at = now(),
      items_examined = coalesce(p_examined, 0),
      items_changed  = coalesce(p_changed, 0),
      error = left(p_error, 4000),
      summary = coalesce(summary, '{}'::jsonb) || jsonb_build_object(
        'source', 'job_runtime', 'job_id', j.id, 'attempts', j.attempts,
        'duration_ms', p_duration_ms, 'result', v_result)
        || case when p_status = 'partial' then jsonb_build_object('unverifiable', true)
                else '{}'::jsonb end
  where id = j.automation_run_id and finished_at is null;

  return jsonb_build_object('finished', true, 'status', p_status);
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Sentinel
-- ---------------------------------------------------------------------------
create or replace function public.job_runtime_signals()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'probe_ok', true,
    'queued', (select count(*) from public.runtime_jobs where status = 'queued'),
    'queued_due', (select count(*) from public.runtime_jobs
                   where status = 'queued' and run_after <= now()),
    'oldest_due_age_s', (select extract(epoch from now() - min(run_after))::integer
                         from public.runtime_jobs
                         where status = 'queued' and run_after <= now()),
    'running', (select count(*) from public.runtime_jobs where status = 'running'),
    'expired_leases', (select count(*) from public.runtime_jobs
                       where status = 'running' and lease_until < now() - interval '10 minutes'),
    'finished_24h', (select count(*) from public.runtime_jobs
                     where finished_at > now() - interval '24 hours'),
    'succeeded_24h', (select count(*) from public.runtime_jobs
                      where finished_at > now() - interval '24 hours' and status = 'succeeded'),
    'failed_24h', (select count(*) from public.runtime_jobs
                   where finished_at > now() - interval '24 hours' and status = 'failed'),
    'partial_24h', (select count(*) from public.runtime_jobs
                    where finished_at > now() - interval '24 hours' and status = 'partial'),
    'last_finished_at', (select max(finished_at) from public.runtime_jobs),
    'managed_automations', (select count(*) from public.admin_automations
                            where enabled and action ? 'job'),
    -- Every enabled job-managed automation must be scheduled as an enqueue.
    -- A cron still posting the legacy command would run the work twice or
    -- outside the runtime; a missing cron would run nothing at all.
    'managed_not_enqueuing', (
      select coalesce(jsonb_agg(a.slug order by a.slug), '[]'::jsonb)
      from public.admin_automations a
      left join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
      where a.enabled and a.action ? 'job'
        and (j.jobid is null or j.command not ilike '%job_enqueue_automation(%')
    ),
    'tick_enabled', (select coalesce(bool_or(enabled), false)
                     from public.admin_automations where slug = 'job_runtime_tick')
  );
$$;

-- ---------------------------------------------------------------------------
-- 6. Grants: none of these are reachable from the browser.
-- ---------------------------------------------------------------------------
revoke all on function public.job_enqueue_automation(text) from public, anon, authenticated;
revoke all on function public.job_claim(text, integer, integer) from public, anon, authenticated;
revoke all on function public.job_finish(bigint, text, text, jsonb, text, integer, integer, integer, boolean)
  from public, anon, authenticated;
revoke all on function public.job_runtime_signals() from public, anon, authenticated;
grant execute on function public.job_enqueue_automation(text) to service_role;
grant execute on function public.job_claim(text, integer, integer) to service_role;
grant execute on function public.job_finish(bigint, text, text, jsonb, text, integer, integer, integer, boolean)
  to service_role;
grant execute on function public.job_runtime_signals() to service_role;

-- ---------------------------------------------------------------------------
-- 7. Teach the reaper to leave runtime rows alone
-- ---------------------------------------------------------------------------
do $patch$
declare
  v_src  text := pg_get_functiondef('public.admin_automation_reap_runs(integer)'::regprocedure);
  v_from text := $s$NOT coalesce(summary,'{}'::jsonb) ? 'pipeline_run_id'$s$;
  v_to   text := $s$NOT (coalesce(summary,'{}'::jsonb) ?| array['pipeline_run_id','job_id'])$s$;
  v_n    integer;
begin
  if position(v_to in v_src) > 0 then
    raise notice 'admin_automation_reap_runs already skips job_runtime rows';
    return;
  end if;
  v_n := (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from);
  if v_n <> 1 then
    raise exception 'admin_automation_reap_runs: expected exactly one exclusion anchor, found %', v_n;
  end if;
  execute replace(v_src, v_from, v_to);
end
$patch$;

-- ---------------------------------------------------------------------------
-- 8. The tick: wake the runner only when there is work
-- ---------------------------------------------------------------------------
-- Conditional post (zero requests when the queue is idle closes as a no-op
-- success, the established shape of hotel_reenrich_stale). An idle minute
-- therefore costs no edge-function invocation, and a deploy window between
-- `db push` and the function deploy cannot fail the tick unless a job is
-- actually due in that window.
insert into public.admin_automations
  (name, slug, action, enabled, trigger, schedule, conditions, managed_by, description, auto_pause_threshold)
values (
  'Job runtime tick', 'job_runtime_tick',
  jsonb_build_object(
    'type', 'cron',
    'jobname', 'job_runtime_tick',
    'command',
    $cmd$SELECT net.http_post(
  url := 'https://xqeacpakadqfxjxjcewc.supabase.co/functions/v1/job-runner',
  headers := jsonb_build_object(
    'Content-Type', 'application/json',
    'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'legacy_anon_key'),
    'x-internal-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'internal_invoke_secret')
  ),
  body := '{}'::jsonb,
  timeout_milliseconds := 30000
)
WHERE EXISTS (
  SELECT 1 FROM public.runtime_jobs
  WHERE (status = 'queued' AND run_after <= now())
     OR (status = 'running' AND lease_until < now())
)$cmd$),
  true, '{"type":"schedule"}'::jsonb, '* * * * *', '[]'::jsonb, 'system',
  'Every minute, if any runtime job is due or any lease has expired, wakes the job-runner '
  || 'edge function. The runner claims jobs, calls their target function, waits for the '
  || 'answer and records it on the run row. Idle minutes issue no request.',
  5
)
on conflict (slug) do nothing;

do $sched$
declare
  v_cmd text;
begin
  select public.admin_automation_effective_command(slug, action->>'command')
    into v_cmd
    from public.admin_automations where slug = 'job_runtime_tick' and enabled;
  if v_cmd is null then
    raise notice 'job_runtime_tick is not enabled; not scheduled';
    return;
  end if;
  perform cron.schedule('job_runtime_tick', '* * * * *', v_cmd);
end
$sched$;

-- ---------------------------------------------------------------------------
-- 9. Postconditions
-- ---------------------------------------------------------------------------
do $verify$
declare
  -- Comments stripped first: the live reaper's comments must not satisfy P1.
  v_src text := regexp_replace(
    pg_get_functiondef('public.admin_automation_reap_runs(integer)'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');
  v_cmd text;
begin
  if position($s$?| array['pipeline_run_id','job_id']$s$ in v_src) = 0 then
    raise exception 'P1 failed: the reaper would close queued runtime runs as no-op successes';
  end if;

  if has_table_privilege('anon', 'public.runtime_jobs', 'select')
     or has_table_privilege('authenticated', 'public.runtime_jobs', 'insert')
     or has_function_privilege('anon', 'public.job_claim(text, integer, integer)', 'execute')
     or has_function_privilege('authenticated', 'public.job_enqueue_automation(text)', 'execute')
     or has_function_privilege('authenticated',
          'public.job_finish(bigint, text, text, jsonb, text, integer, integer, integer, boolean)', 'execute')
     or has_function_privilege('authenticated', 'public.job_runtime_signals()', 'execute') then
    raise exception 'P2 failed: the job runtime is reachable from anon or authenticated';
  end if;

  -- The enqueue must never be wrapped as an HTTP dispatcher: a wrapped command
  -- expects a filed request that never comes.
  if public.admin_automation_effective_command('x', 'select public.job_enqueue_automation(''x'')')
     <> 'select public.job_enqueue_automation(''x'')' then
    raise exception 'P3 failed: job_enqueue_automation commands would be wrapped as HTTP dispatchers';
  end if;

  select command into v_cmd from cron.job where jobname = 'job_runtime_tick';
  if exists (select 1 from public.admin_automations where slug = 'job_runtime_tick' and enabled)
     and (v_cmd is null or v_cmd not ilike '%admin_automation_run_begin%'
          or v_cmd not ilike '%automation_http_post%') then
    raise exception 'P4 failed: job_runtime_tick is enabled but not scheduled in tracked form';
  end if;
end
$verify$;
