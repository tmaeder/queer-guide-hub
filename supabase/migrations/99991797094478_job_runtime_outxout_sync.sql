-- Out x Out catalogue sync on the job runtime.
--
--   outxout_sync_continue  every minute  select public.outxout_tick(false);
--   outxout_weekly_sync    0 6,7 * * 3   select public.outxout_tick(true);
--
-- outxout_tick decides whether a sync run is due (opening the Wednesday run
-- when p_start), and if so posts {"run_id": ...} to source-outxout through
-- pg_net with a 55s timeout. Neither cron command was wrapped by run
-- tracking, so the only record of these calls was pg_cron's own "succeeded",
-- written the moment the request was queued: whether source-outxout answered,
-- or how, was never recorded anywhere.
--
-- The decision moves into outxout_due_run(p_start), unchanged. Two body
-- functions call it and hand the run id to the runtime:
--   job_body_outxout_continue()  -> outxout_due_run(false)
--   job_body_outxout_weekly()    -> outxout_due_run(true)
-- Both return NULL while any Out x Out sync job is still queued or running,
-- under either automation. The two crons coincide on Wednesday mornings, and
-- pg_net could post twice for one run there; source-outxout's claim refused
-- the second call as busy, but it was still a wasted call.
--
-- outxout_tick keeps posting through pg_net and is what
-- job_runtime_revert_automation restores, so it now calls outxout_due_run too.
--
-- source-outxout chains its own batches: at the end of each one it calls
-- outxout_release, which called outxout_tick(false) and so posted the next
-- batch through pg_net at once. Left alone, that chain would keep the sync on
-- pg_net and the runtime would only start it. While outxout_sync_continue is
-- on the runtime, outxout_release now enqueues the next batch as a runtime
-- job instead, keyed 'outxout_chain:<finished batch lease token>' (the chain
-- job calling it is still running, so a per-run key would collide with
-- itself). The body functions above count open chain jobs too. A chain job
-- has no automation run row; its outcome is on runtime_jobs. Reverted, the
-- release falls back to outxout_tick.
--
-- Timeout 90s: source-outxout stops claiming new work after 32s and then
-- finishes its batch. It gates on requireInternalOrAdmin.
--
-- ROLLBACK: select public.job_runtime_revert_automation('outxout_sync_continue');
--           select public.job_runtime_revert_automation('outxout_weekly_sync');

CREATE OR REPLACE FUNCTION public.outxout_due_run(p_start boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare rid uuid;local_now timestamp;due timestamp;
begin
 perform pg_advisory_xact_lock(hashtext('outxout-sync-tick'));
 update outxout_sync_runs r set phase='failed',error='pipeline_'||p.status,lease_until=null from pipeline_runs p where r.id=p.id and r.phase in('collect','process') and p.status in('cancelled','failed');
 select id into rid from outxout_sync_runs where phase in('collect','process') limit 1;
 local_now:=now() at time zone 'Europe/Zurich';due:=date_trunc('week',local_now)+interval '2 days 8 hours';
 if rid is null and p_start and local_now>=due and not exists(select 1 from outxout_sync_runs where scope='catalogue' and created_at>=due at time zone 'Europe/Zurich') then rid:=outxout_open_run('cron');end if;
 if rid is null then return null;end if;
 if not exists(select 1 from pipeline_runs where id=rid and status='running') then return null;end if;
 if exists(select 1 from outxout_sync_runs where id=rid and lease_until>now()) then return null;end if;
 return rid;
end $function$;

CREATE OR REPLACE FUNCTION public.outxout_tick(p_start boolean DEFAULT false)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare rid uuid;request_id bigint;
begin
 rid:=outxout_due_run(p_start);
 if rid is null then return null;end if;
 select net.http_post(url:='https://xqeacpakadqfxjxjcewc.supabase.co/functions/v1/source-outxout',headers:=jsonb_build_object('Content-Type','application/json','X-Internal-Secret',(select decrypted_secret from vault.decrypted_secrets where name='internal_invoke_secret')),body:=jsonb_build_object('run_id',rid),timeout_milliseconds:=55000) into request_id;
 return request_id;
end $function$;

CREATE OR REPLACE FUNCTION public.job_body_outxout_sync(p_start boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare rid uuid;
begin
  -- Serialize both cron enqueues before checking for an open job.
  perform pg_advisory_xact_lock(hashtext('outxout-sync-tick'));
  if exists (
    select 1 from public.runtime_jobs
    where (dedupe_key in ('automation:outxout_sync_continue', 'automation:outxout_weekly_sync')
           or dedupe_key like 'outxout\_chain:%')
      and status in ('queued', 'running')
  ) then
    return null;
  end if;
  rid := public.outxout_due_run(p_start);
  if rid is null then
    return null;
  end if;
  return jsonb_build_object('run_id', rid);
end $function$;

CREATE OR REPLACE FUNCTION public.job_body_outxout_continue()
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ select public.job_body_outxout_sync(false) $function$;

CREATE OR REPLACE FUNCTION public.job_body_outxout_weekly()
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ select public.job_body_outxout_sync(true) $function$;

REVOKE ALL ON FUNCTION public.outxout_due_run(boolean) FROM PUBLIC, anon, authenticated;
-- outxout_release runs as the caller (source-outxout's service role) and calls it.
GRANT EXECUTE ON FUNCTION public.outxout_due_run(boolean) TO service_role;
REVOKE ALL ON FUNCTION public.job_body_outxout_sync(boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.job_body_outxout_continue() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.job_body_outxout_weekly() FROM PUBLIC, anon, authenticated;

DO $release$
DECLARE
  v_src  text := pg_get_functiondef('public.outxout_release(uuid,uuid)'::regprocedure);
  v_from text := '  perform outxout_tick(false);';
  v_to   text := $t$  if exists(select 1 from admin_automations where slug='outxout_sync_continue' and enabled and action ? 'job') then
   -- On the job runtime: queue the next batch instead of posting it.
   if outxout_due_run(false) is not null then
    insert into runtime_jobs(kind,dedupe_key,payload,max_attempts,lease_seconds,priority)
    values('invoke_function','outxout_chain:'||p_token,
     jsonb_build_object('function','source-outxout','body',jsonb_build_object('run_id',p_run),'timeout_ms',90000),1,210,100)
    on conflict(dedupe_key) where status in('queued','running') and dedupe_key is not null do nothing;
   end if;
  else
   perform outxout_tick(false);
  end if;$t$;
BEGIN
  IF position('outxout_chain:' IN v_src) > 0 THEN
    RETURN;  -- already patched
  END IF;
  IF (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1 THEN
    RAISE EXCEPTION 'outxout_release: expected exactly one "perform outxout_tick(false);" to patch';
  END IF;
  EXECUTE replace(v_src, v_from, v_to);
END
$release$;

do $adopt$
declare
  r       record;
  a       record;
  v_cmd   text;
  v_new   text;
  v_jobid bigint;
begin
  for r in
    select * from (values
      ('outxout_sync_continue', 'outxout_tick(false)', 'job_body_outxout_continue'),
      ('outxout_weekly_sync',   'outxout_tick(true)',  'job_body_outxout_weekly')
    ) as t(slug, call, body_fn)
  loop
    select id, slug, action into a from public.admin_automations where slug = r.slug;
    if a.id is null then
      raise notice '%: no registry row', r.slug;
      continue;
    end if;
    if a.action ? 'job' then
      raise notice '%: already on the job runtime', r.slug;
      continue;
    end if;
    select jobid, command into v_jobid, v_cmd
    from cron.job where jobname = coalesce(a.action->>'jobname', a.slug);
    v_cmd := coalesce(a.action->>'command', v_cmd, '');
    if position(r.call in v_cmd) = 0 or v_cmd ~* 'http_post' then
      raise notice '%: command is not "select public.%;" (%); not adopted', r.slug, r.call, v_cmd;
      continue;
    end if;
    v_new := 'select public.job_enqueue_automation(' || quote_literal(a.slug) || ')';

    update public.admin_automations
    set action = action || jsonb_build_object(
          'legacy_command', v_cmd,
          'command', v_new,
          'job', jsonb_build_object(
            'kind', 'invoke_function',
            'function', 'source-outxout',
            'body', '{}'::jsonb,
            'body_fn', r.body_fn,
            'timeout_ms', 90000))
    where id = a.id;

    if v_jobid is not null then
      perform cron.alter_job(v_jobid, command => v_new);
    end if;
    raise notice '%: adopted', r.slug;
  end loop;
end
$adopt$;

do $verify$
declare
  v_bad text;
  v_src text;
begin
  -- P1: outxout_tick still posts (it is the rollback), through outxout_due_run.
  v_src := regexp_replace(pg_get_functiondef('public.outxout_tick(boolean)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
  if position('outxout_due_run(p_start)' in v_src) = 0
     or position('/functions/v1/source-outxout' in v_src) = 0 then
    raise exception 'P1 failed: outxout_tick does not post the run from outxout_due_run';
  end if;
  if position('net.http_post' in regexp_replace(pg_get_functiondef('public.outxout_due_run(boolean)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) > 0 then
    raise exception 'P1 failed: outxout_due_run posts';
  end if;

  -- P1b: the release chains through the runtime when adopted.
  v_src := regexp_replace(pg_get_functiondef('public.outxout_release(uuid,uuid)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
  if position('''outxout_chain:''||p_token' in v_src) = 0
     or position('perform outxout_tick(false);' in v_src) = 0 then
    raise exception 'P1b failed: outxout_release does not chain through the runtime with a tick fallback';
  end if;

  -- P2: adopted rows carry the runtime spec, and an enabled row's cron enqueues.
  select string_agg(a.slug, ', ') into v_bad
  from public.admin_automations a
  join (values ('outxout_sync_continue', 'job_body_outxout_continue', 'outxout_tick(false)'),
               ('outxout_weekly_sync',   'job_body_outxout_weekly',   'outxout_tick(true)')) as t(slug, body_fn, call)
    on t.slug = a.slug
  left join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
  where a.action ? 'job'
    and (
      a.action->>'command' <> 'select public.job_enqueue_automation(' || quote_literal(a.slug) || ')'
      or position(t.call in coalesce(a.action->>'legacy_command', '')) = 0
      or a.action->'job'->>'function' is distinct from 'source-outxout'
      or a.action->'job'->>'body_fn' is distinct from t.body_fn
      or to_regprocedure('public.' || t.body_fn || '()') is null
      or (a.enabled and (j.jobid is null or j.command <> a.action->>'command'))
    );
  if v_bad is not null then
    raise exception 'P2 failed: Out x Out sync rows not in their adopted state: %', v_bad;
  end if;
end
$verify$;
