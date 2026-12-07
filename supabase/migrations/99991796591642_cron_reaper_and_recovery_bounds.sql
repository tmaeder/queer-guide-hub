-- The reaper accumulated 45,689 open runs and timed out joining all of them.
-- Durable pipeline ledgers belong to their worker; never finalize or overwrite them.
-- Keep response-ID/time-window verdicts intact; process oldest runs in bounded
-- batches. The candidate SELECT measured 5.3s for 500 instead of timing out.
do $patch$
declare source text; code text; before_text text; after_text text;
begin
  source:=pg_get_functiondef('public.admin_automation_reap_runs(integer)'::regprocedure);
  code:=regexp_replace(pg_get_functiondef('public.admin_automation_reap_runs(integer)'::regprocedure),'--[^'||chr(10)||']*','','g');
  before_text:='FROM public.admin_automation_runs run';
  after_text:=$text$FROM (SELECT id, started_at, status FROM public.admin_automation_runs
      WHERE status='running' AND NOT coalesce(summary,'{}'::jsonb) ? 'pipeline_run_id'
      ORDER BY started_at,id LIMIT 500) run$text$;
  if position(after_text in code)=0 then
    if (length(code)-length(replace(code,before_text,'')))/length(before_text)<>1 then
      raise exception 'Unexpected automation reaper candidate query';
    end if;
    execute replace(source,before_text,after_text);
  end if;

  source:=pg_get_functiondef('public.recover_lavenderatlas_pipeline()'::regprocedure);
  code:=regexp_replace(pg_get_functiondef('public.recover_lavenderatlas_pipeline()'::regprocedure),'--[^'||chr(10)||']*','','g');
  -- r is also the PL/pgSQL loop record; the failed-run table alias must differ.
  if position('last_error=failed_run.error_message' in code)=0 then
    before_text:=$text$last_error=r.error_message,updated_at=now() FROM (SELECT error_message FROM public.pipeline_runs WHERE pipeline_name='lavenderatlas-weekly-sync' AND status='failed' ORDER BY created_at DESC LIMIT 1)r$text$;
    after_text:=$text$last_error=failed_run.error_message,updated_at=now() FROM (SELECT error_message FROM public.pipeline_runs WHERE pipeline_name='lavenderatlas-weekly-sync' AND status='failed' ORDER BY created_at DESC LIMIT 1)failed_run$text$;
    if position(before_text in code)=0 then raise exception 'Unexpected Lavender recovery query';end if;
    execute replace(source,before_text,after_text);
  end if;
end
$patch$;

-- Catch up the bounded telemetry backlog every minute, then keep current.
-- Registry remains canonical; operator disable and failure thresholds survive.
do $restore$
declare job record; command_text text; job_name text;
begin
  for job in select * from(values
    ('admin_automation_reap','Automation run reaper','* * * * *','admin_automation_reap',
     'SET statement_timeout=''120s''; SELECT public.admin_automation_reap_tick();'),
    ('lavenderatlas_pipeline_recovery','Recover Lavender Atlas batches','*/5 * * * *','lavenderatlas-pipeline-recovery',
     'SET statement_timeout=''120s''; SELECT public.recover_lavenderatlas_pipeline();')
  ) v(slug,name,schedule,jobname,command) loop
    insert into public.admin_automations(slug,name,description,managed_by,trigger,action,schedule,enabled,
      lifecycle_state,consecutive_failures,consecutive_partials,last_run_status)
    values(job.slug,job.name,'Restored after verified cron root-cause repair','system','{"type":"schedule"}',
      jsonb_build_object('type','cron','jobname',job.jobname,'command',job.command),job.schedule,true,'active',0,0,null)
    on conflict(slug) do update set action=excluded.action,schedule=excluded.schedule,enabled=true,
      lifecycle_state='active',consecutive_failures=0,consecutive_partials=0,last_run_status=null
      where admin_automations.lifecycle_state='auto_paused'
        or (admin_automations.lifecycle_state='active' and admin_automations.enabled);
    if not found then continue;end if;
    select public.admin_automation_effective_command(a.slug,a.action->>'command'),a.action->>'jobname'
      into command_text,job_name from public.admin_automations a where a.slug=job.slug;
    perform cron.schedule(job_name,job.schedule,command_text);
    if not exists(select 1 from cron.job where jobname=job_name and active and command=command_text) then
      raise exception 'Cron recovery failed for %',job.slug;
    end if;
  end loop;
end
$restore$;
