-- The transport reaper erased private review checkpoints as no-request no-ops.
-- Its ownership exclusion is applied first. Keep old evidence/history unchanged;
-- restart only the latest proven ledger-loss run and re-fetch every source.
do $recover$
declare job record; prior record; command_text text;
begin
  select * into job from public.admin_automations
    where slug='outxout_official_dates_continue' and lifecycle_state='auto_paused';
  if not found or not exists(select 1 from public.admin_automations
    where slug='outxout_official_dates_weekly' and enabled) then return;end if;
  if position('outxout-official-dates' in coalesce(job.action->>'command',''))=0 then
    raise exception 'Official-date continuation command missing';
  end if;
  if not exists(select 1 from public.pipeline_runs where pipeline_name='outxout-official-date-review'
    and status in('running','queued') and context->>'policy'='outxout-official-dates-v1'
    and coalesce(context->>'dry_run','false')<>'true') then
    select p.id,p.pipeline_id into prior from public.pipeline_runs p
    join public.pipeline_definitions d on d.id=p.pipeline_id and d.is_enabled
    join public.admin_automation_runs ledger on ledger.id::text=p.context->>'review_ledger_id'
      and ledger.automation_slug='outxout_official_dates_weekly'
    where p.pipeline_name='outxout-official-date-review' and p.status='failed'
      and p.error_message='reaped: running > 86400 s without heartbeat'
      and p.context->>'policy'='outxout-official-dates-v1'
      and coalesce(p.context->>'dry_run','false')<>'true'
      and ledger.summary @> '{"no_request":true}'::jsonb
      and not exists(select 1 from public.pipeline_runs newer
        where newer.pipeline_name=p.pipeline_name and newer.created_at>p.created_at
          and newer.context->>'policy'='outxout-official-dates-v1'
          and coalesce(newer.context->>'dry_run','false')<>'true')
    order by p.created_at desc limit 1;
    if found then
      insert into public.pipeline_runs(pipeline_id,pipeline_name,status,started_at,triggered_by,context,items_total)
      values(prior.pipeline_id,'outxout-official-date-review','running',now(),'recovery:ledger-owner',
        jsonb_build_object('policy','outxout-official-dates-v1','dry_run',false,
          'review_retry_of',prior.id,'results','{}'::jsonb,'source_cache','{}'::jsonb,'attempts','{}'::jsonb),21);
    end if;
  end if;
  update public.admin_automations set enabled=true,lifecycle_state='active',
    consecutive_failures=0,consecutive_partials=0,last_run_status=null where slug=job.slug;
  command_text:=public.admin_automation_effective_command(job.slug,job.action->>'command');
  perform cron.schedule(job.action->>'jobname',job.schedule,command_text);
  if not exists(select 1 from cron.job where jobname=job.action->>'jobname' and active and command=command_text)then
    raise exception 'Official-date continuation restoration failed';
  end if;
end
$recover$;
