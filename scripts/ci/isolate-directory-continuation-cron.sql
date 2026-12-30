-- Local snapshot replay only: exact directory cron registration/cadence
-- migrations must run between pre and post in the same psql -1 transaction.
select set_config('qg.ci.directory_continuation_version', :'directory_continuation_version', true);
select set_config('qg.ci.directory_continuation_phase', :'directory_continuation_phase', true);

do $directory_continuation_ci$
declare
  version text := current_setting('qg.ci.directory_continuation_version');
  phase text := current_setting('qg.ci.directory_continuation_phase');
  target record;
  j record;
  a record;
  job_count integer;
  automation_count integer;
  old_job_count integer;
  old_automation_count integer;
  old_enabled boolean;
  expected_count integer;
  expected_automation_count integer;
  expected_enabled boolean;
  enabled_value boolean;
  expected_schedule text;
  expected_body text;
  key text;
begin
  if phase not in ('pre', 'post') or version not in
    ('99991798620201','99991798623000','99991798623011',
     '99991798623013','99991798623014','99991798623016','99991798623019','99991798623020','99991798623024','99991798491664','99991798623027','99991798623028','99991798623029','99991798623031','99991798623032') then
    raise exception 'Unknown local directory continuation replay phase';
  end if;
  if phase = 'pre' then
    perform set_config('qg.ci.directory_continuation_token', version || ':' || txid_current()::text, true);
  elsif current_setting('qg.ci.directory_continuation_token', true) is distinct from version || ':' || txid_current()::text then
    raise exception 'Directory continuation pre and post must share a transaction';
  end if;

  for target in
    select * from (values
      ('99991798620201',1,'directory_closure_watch','47 7 * * *','47 7 * * *',
       'select api_private.directory_closure_watch()',false,false,false,null::text,null::text),
      ('99991798623000',1,'directory_review_research','12 8,14,20 * * *','12 8,14,20 * * *',
       'select public.job_enqueue_automation(''directory_review_research'')',true,true,false,null,null),
      ('99991798623011',1,'directory_social_rotation','*/4 * * * *','* * * * *',
       'select public.job_enqueue_automation(''directory_social_rotation'')',true,false,false,null,'job_body_directory_social_rotation'),
      ('99991798623013',1,'directory_social_rotation','* * * * *','*/2 * * * *',
       'select public.job_enqueue_automation(''directory_social_rotation'')',true,false,false,'job_body_directory_social_rotation','job_body_directory_social_rotation'),
      ('99991798623013',2,'directory_social_initial','1-59/2 * * * *','1-59/2 * * * *',
       'select public.job_enqueue_automation(''directory_social_initial'')',true,false,true,null,'job_body_directory_social_initial'),
      ('99991798623014',1,'directory_closure_watch','47 7 * * *','2,17,32,47 * * * *',
       'select api_private.directory_closure_watch()',false,false,false,null,null),
      ('99991798623014',2,'directory_review_research','12 8,14,20 * * *','4-59/5 * * * *',
       'select public.job_enqueue_automation(''directory_review_research'')',true,false,false,null,'job_body_directory_research_due'),
      ('99991798623016',1,'directory_review_research','4-59/5 * * * *','*/2 * * * *',
       'select public.job_enqueue_automation(''directory_review_research'')',true,false,false,'job_body_directory_research_due','job_body_directory_research_due'),
      ('99991798623019',1,'directory_social_rotation','*/2 * * * *','* * * * *',
       'select public.job_enqueue_automation(''directory_social_rotation'')',true,false,false,'job_body_directory_social_rotation','job_body_directory_social_rotation'),
      ('99991798623019',2,'directory_social_initial','1-59/2 * * * *','* * * * *',
       'select public.job_enqueue_automation(''directory_social_initial'')',true,false,false,'job_body_directory_social_initial','job_body_directory_social_initial'),
      ('99991798623020',1,'directory_social_rotation','* * * * *','15 seconds',
       'select public.job_enqueue_automation(''directory_social_rotation'')',true,false,false,'job_body_directory_social_rotation','job_body_directory_social_rotation'),
      ('99991798623020',2,'directory_social_initial','* * * * *','15 seconds',
       'select public.job_enqueue_automation(''directory_social_initial'')',true,false,false,'job_body_directory_social_initial','job_body_directory_social_initial'),
      ('99991798623024',1,'directory-local-source-recovery','10 seconds','10 seconds',
       'select api_private.directory_local_sources()',false,false,false,null,null),
      ('99991798491664',1,'review-city-region-receipts','33 3 * * *','33 3 * * *',
       $job$set lock_timeout='3s'; set statement_timeout='3min'; select api_private.reconcile_review_evidence();$job$,false,false,false,null,null),
      ('99991798623027',1,'directory-press-index','6 seconds','6 seconds',
       'select api_private.directory_index_press()',false,false,false,null,null),
      ('99991798623028',1,'directory_social_rotation','15 seconds','8 seconds',
       'select public.job_enqueue_automation(''directory_social_rotation'')',true,false,false,'job_body_directory_social_rotation','job_body_directory_social_rotation'),
      ('99991798623028',2,'directory_social_initial','15 seconds','8 seconds',
       'select public.job_enqueue_automation(''directory_social_initial'')',true,false,false,'job_body_directory_social_initial','job_body_directory_social_initial'),
      ('99991798623029',1,'directory-press-recovery','12 seconds','12 seconds',
       'select api_private.directory_press_backfill()',false,false,false,null,null),
      ('99991798623031',1,'directory-refresh-changed-links','*/15 * * * *','*/15 * * * *',
       'select api_private.directory_refresh_changed_links()',false,false,false,null,null),
      ('99991798623032',1,'directory-press-recovery','12 seconds','7 seconds',
       'select api_private.directory_press_backfill()',false,false,false,null,null)
    ) as t(migration,ord,jobname,old_schedule,new_schedule,command,automation,register,clone,old_body,new_body)
    where migration = version order by ord
  loop
    key := 'qg.ci.continuation_' || replace(target.jobname,'-','_');
    select count(*) into job_count from cron.job where jobname = target.jobname;
    if job_count > 1 then
      raise exception 'Unexpected local directory continuation job count: %', target.jobname;
    end if;
    automation_count := 0;
    enabled_value := false;
    if target.automation then
      select count(*) into automation_count from public.admin_automations where slug = target.jobname;
      if automation_count > 1 then
        raise exception 'Unexpected local directory continuation automation count: %', target.jobname;
      end if;
      if automation_count = 1 then
        select enabled,schedule,action into strict a from public.admin_automations where slug = target.jobname;
        enabled_value := a.enabled;
        expected_schedule := case when phase = 'pre' then target.old_schedule else target.new_schedule end;
        expected_body := case when phase = 'pre' then target.old_body else target.new_body end;
        if a.enabled is null or a.schedule is distinct from expected_schedule
           or a.action->>'type' is distinct from 'cron'
           or a.action->>'jobname' is distinct from target.jobname
           or a.action->>'command' is distinct from target.command
           or a.action#>>'{job,kind}' is distinct from 'invoke_function'
           or a.action#>>'{job,function}' is distinct from 'directory-review-research'
           or a.action#>>'{job,body_fn}' is distinct from expected_body then
          raise exception 'Unexpected local directory continuation automation metadata: %', target.jobname;
        end if;
      end if;
    end if;

    if phase = 'pre' then
      if target.clone and (job_count <> 0 or automation_count <> 0) then
        raise exception 'Unexpected pre-existing local directory continuation clone';
      end if;
      perform set_config(key || '_jobs', job_count::text, true);
      perform set_config(key || '_automations', automation_count::text, true);
      perform set_config(key || '_enabled',
        enabled_value::text, true);
      expected_schedule := target.old_schedule;
    else
      old_job_count := current_setting(key || '_jobs')::integer;
      old_automation_count := current_setting(key || '_automations')::integer;
      old_enabled := current_setting(key || '_enabled')::boolean;
      expected_automation_count := old_automation_count;
      expected_enabled := old_enabled;
      if target.register and old_automation_count = 0 then
        expected_automation_count := 1;
        expected_enabled := true;
      elsif target.clone then
        expected_automation_count := current_setting('qg.ci.continuation_directory_social_rotation_automations')::integer;
        expected_enabled := current_setting('qg.ci.continuation_directory_social_rotation_enabled')::boolean;
      end if;
      if automation_count <> expected_automation_count or
         (automation_count = 1 and enabled_value is distinct from expected_enabled) then
        raise exception 'Local directory continuation automation identity changed: %', target.jobname;
      end if;
      -- Preserve the exact historical conditional registration/no-op. The
      -- local cron row need not exist in an anonymous schema-only snapshot.
      if not target.automation or (automation_count = 1 and expected_enabled) then
        expected_count := 1;
        expected_schedule := target.new_schedule;
      else
        expected_count := old_job_count;
        expected_schedule := target.old_schedule;
      end if;
      if job_count <> expected_count then
        raise exception 'Local directory continuation job cardinality changed: %', target.jobname;
      end if;
    end if;

    if job_count = 0 then continue; end if;
    select jobid, command, schedule, database, username into strict j
      from cron.job where jobname = target.jobname;
    if j.command is distinct from target.command
       or j.schedule is distinct from expected_schedule
       or j.database is distinct from current_database()
       or j.username is distinct from current_user then
      raise exception 'Unexpected local directory continuation cron metadata: %', target.jobname;
    end if;
    perform cron.alter_job(j.jobid, active := false);
    if not exists (select from cron.job where jobid = j.jobid and active is false) then
      raise exception 'Local directory continuation cron job did not become inactive: %', target.jobname;
    end if;
  end loop;
end
$directory_continuation_ci$;
