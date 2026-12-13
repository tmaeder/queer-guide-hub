-- Fix and re-enable the ingestion automations that auto-paused 2026-12-04..13.
--
-- Causes, measured on prod 2026-12-13 (indexes in 99991797176362/64/66, the
-- worker and edge changes ship in the same PR):
--
-- * event/venue/marketplace/news_ingestion_queue: the commit SQL stage ran
--   through PostgREST's 8s statement_timeout. A two-row event commit resolves
--   cities (0.6-4.7s), fires ~50 event triggers and the staging review
--   reconcile (a review_queue seq scan), so under load the same cohort
--   timed out three times in a row (10 min apart) and paused a job that had
--   4,659 successes in ten days. ingestion-domain-worker now runs SQL stages
--   on a direct connection with the stage's own budget, and records
--   timeouts as `partial` (no auto-pause count). News also failed in the
--   review gate: its staging rejects waited on row locks held by
--   review_automatic_resolution (30-90s runs) plus the reconcile seq scan.
-- * personality_auto_promote: the only promotable candidate fails the
--   deferred editorial publication guard, which raised at commit and rolled
--   back the whole run every night. The guard now fires per row and a
--   failing row is skipped and counted.
-- * Out x Out: the sitemap work item queues ~5,200 tasks; outxout_finish_work
--   inserted them one by one (15.4s measured) inside the 8s limit, so each
--   weekly run failed with source_work_failed_after_retries. Tasks are now
--   queued set-based in 1,000-row chunks through outxout_add_work.
-- * Pride Places: prideplaces_scan_continue ran at the job runtime's default
--   priority 100 and waited ~9 min per batch, so the 2026-12-13 scan did 150
--   of 882 pages before its six-hour limit. It is an every-minute scanner
--   like news_fill_rss and festival_programme_scan, which run at priority 10.
-- * staging_geocode: work list timeout and wrong rows (see 99991797176366).
-- * city_ingestion_pilot: normalize counted a second staged copy of the same
--   payload as a failure; pipeline-normalize now records it as a duplicate.
--
-- Recovery follows 99991797076850: registry first, then the cron job from
-- admin_automation_effective_command(); queue_domain parents have no cron of
-- their own (ingestion_queue_dispatch drives them, and the parent switch
-- trigger moves their stage crons). personality_auto_promote is an rpc row,
-- so its cron is scheduled here, as in 20260725130000. This file does not call
-- the global sync_automations_to_cron().

-- 1. Promoter: skip rows the editorial guard refuses instead of aborting.
create or replace function public.run_personality_auto_promote(p_limit integer default 300)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_automation_id uuid;
  v_run_id bigint;
  v_examined int := 0;
  v_promoted int := 0;
  v_skipped int := 0;
  v_reasons jsonb := '{}'::jsonb;
  v_reason text;
  s record;
begin
  select id into v_automation_id from public.admin_automations where slug = 'personality_auto_promote';
  insert into public.admin_automation_runs (automation_id, automation_slug, started_at, status)
    values (v_automation_id, 'personality_auto_promote', now(), 'success') returning id into v_run_id;

  -- The guard is a deferred constraint trigger: left deferred it fires at
  -- commit, outside any per-row handler, and one bad row rolls back the run.
  set constraints public.personality_editorial_publication_insert,
                  public.personality_editorial_publication_update immediate;
  for s in select p.id from public.personalities_promotable(greatest(1, least(p_limit, 1000))) p loop
    v_examined := v_examined + 1;
    begin
      if (public.promote_personality(s.id, 'moderate-auto-cron'))->>'promoted' = 'true' then
        v_promoted := v_promoted + 1;
      end if;
    exception when check_violation then
      v_skipped := v_skipped + 1;
      v_reason := left(sqlerrm, 160);
      v_reasons := v_reasons || jsonb_build_object(v_reason, coalesce((v_reasons->>v_reason)::int, 0) + 1);
    end;
  end loop;
  set constraints public.personality_editorial_publication_insert,
                  public.personality_editorial_publication_update deferred;

  update public.admin_automation_runs
     set finished_at = now(), items_examined = v_examined, items_changed = v_promoted,
         summary = jsonb_build_object('promoted', v_promoted, 'skipped_editorial', v_skipped,
                                      'skip_reasons', v_reasons)
   where id = v_run_id;
  update public.admin_automations set last_run_at = now(), last_run_status = 'success'
   where id = v_automation_id;
  return jsonb_build_object('promoted', v_promoted, 'skipped_editorial', v_skipped, 'skip_reasons', v_reasons);
end;
$$;

-- 2. Out x Out: set-based task queueing.
create or replace function public.outxout_add_work(p_run uuid, p_token uuid, p_tasks jsonb)
returns integer
language plpgsql
set search_path to 'public'
as $$
declare v_added integer;
begin
  if not exists (select 1 from outxout_sync_runs where id = p_run and lease_token = p_token
                 and lease_until > now() and phase = 'collect' for update) then
    raise exception 'lease_expired';
  end if;
  if jsonb_typeof(p_tasks) <> 'array' or jsonb_array_length(p_tasks) > 2000 then
    raise exception 'invalid_task_batch';
  end if;
  insert into outxout_sync_work (run_id, kind, url, payload, priority)
  select p_run, t->>'kind', t->>'url', coalesce(t->'payload', '{}'), coalesce((t->>'priority')::int, 10)
    from jsonb_array_elements(p_tasks) t
  on conflict do nothing;
  get diagnostics v_added = row_count;
  return v_added;
end;
$$;

create or replace function public.outxout_finish_work(p_run uuid, p_token uuid, p_work bigint,
  p_items jsonb default '[]'::jsonb, p_tasks jsonb default '[]'::jsonb, p_error text default null)
returns void
language plpgsql
set search_path to 'public'
as $$
begin
 if not exists(select 1 from outxout_sync_runs where id=p_run and lease_token=p_token and lease_until>now() and phase='collect' for update) then raise exception 'lease_expired';end if;
 if not exists(select 1 from outxout_sync_work where id=p_work and run_id=p_run and status='pending' for update) then return;end if;
 if p_error is not null then
  update outxout_sync_work set attempts=attempts+1,error=p_error,status=case when attempts>=2 then 'failed' else 'pending' end,retry_at=now()+interval '1 minute' where id=p_work;return;
 end if;
 perform outxout_ingest(p_run,p_items);
 insert into outxout_sync_work(run_id,kind,url,payload,priority)
 select p_run,t->>'kind',t->>'url',coalesce(t->'payload','{}'),coalesce((t->>'priority')::int,10)
   from jsonb_array_elements(coalesce(p_tasks,'[]'::jsonb)) t
 on conflict do nothing;
 update outxout_sync_work set status='done',completed_at=now(),error=null where id=p_work;
end $$;

revoke all on function public.outxout_add_work(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.outxout_add_work(uuid, uuid, jsonb) to service_role;

-- 3. Pride Places continuation ahead of the default-priority backlog.
update public.admin_automations
   set action = jsonb_set(action, '{job,priority}', to_jsonb(10))
 where slug = 'prideplaces_scan_continue' and action ? 'job';

-- 4. Re-enable.
do $reenable$
declare
  r record;
  v_job bigint;
  v_cmd text;
begin
  perform set_config('app.automation_state_reason',
    'causes fixed in 99991797176362-68 (direct SQL stages, indexes, promoter, geocode, normalize); re-enabled', true);

  update public.admin_automations
     set enabled = true, consecutive_failures = 0, consecutive_partials = 0
   where slug in ('event_ingestion_queue', 'venue_ingestion_queue', 'marketplace_ingestion_queue',
                  'news_ingestion_queue', 'staging_geocode', 'city_ingestion_pilot',
                  'personality_auto_promote')
     and lifecycle_state not in ('completed', 'retired', 'consolidated');

  for r in
    select a.slug, a.schedule, coalesce(a.action->>'jobname', a.slug) as jobname, a.action->>'command' as command
      from public.admin_automations a
     where a.slug in ('staging_geocode', 'city_ingestion_pilot') and a.enabled
  loop
    v_cmd := public.admin_automation_effective_command(r.slug, r.command);
    if v_cmd is null or r.schedule is null then
      raise exception '% has no command or schedule to restore', r.slug;
    end if;
    select jobid into v_job from cron.job where jobname = r.jobname;
    if v_job is null then
      perform cron.schedule(r.jobname, r.schedule, v_cmd);
    else
      perform cron.alter_job(v_job, schedule => r.schedule, command => v_cmd, active => true);
    end if;
  end loop;

  if exists (select 1 from public.admin_automations where slug = 'personality_auto_promote' and enabled) then
    select jobid into v_job from cron.job where jobname = 'personality_auto_promote';
    if v_job is null then
      perform cron.schedule('personality_auto_promote', '50 3 * * *',
        'select public.run_personality_auto_promote()');
    else
      perform cron.alter_job(v_job, active => true);
    end if;
  end if;
end
$reenable$;

do $verify$
declare v_bad text;
begin
  select string_agg(a.slug, ', ') into v_bad
    from public.admin_automations a
    left join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
   where a.slug in ('staging_geocode', 'city_ingestion_pilot', 'personality_auto_promote')
     and a.enabled and (j.jobid is null or not j.active);
  if v_bad is not null then
    raise exception 'enabled but not scheduled: %', v_bad;
  end if;

  if coalesce((select (action->'job'->>'priority')::int from public.admin_automations
                where slug = 'prideplaces_scan_continue'), 10) <> 10 then
    raise exception 'prideplaces_scan_continue priority not set';
  end if;

  if position('set constraints' in lower(regexp_replace(pg_get_functiondef('public.run_personality_auto_promote(integer)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g'))) = 0 then
    raise exception 'run_personality_auto_promote does not fire the editorial guard per row';
  end if;

  if position('jsonb_array_elements(coalesce(p_tasks' in regexp_replace(pg_get_functiondef('public.outxout_finish_work(uuid,uuid,bigint,jsonb,jsonb,text)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'outxout_finish_work still inserts tasks row by row';
  end if;
end
$verify$;
