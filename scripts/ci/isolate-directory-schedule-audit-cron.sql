-- Local snapshot replay only. The historical first capture must observe only
-- a baseline of the exact inactive/absent local jobs and no writer metadata.
-- Keep the original SQL intact inside one psql -1 transaction.
select set_config('qg.ci.directory_audit_phase', :'directory_audit_phase', true);

do $directory_audit_ci$
declare
  phase text := current_setting('qg.ci.directory_audit_phase');
  target record;
  j record;
  a record;
  matches integer;
begin
  if phase not in ('pre','post') then
    raise exception 'Unknown local directory audit replay phase';
  end if;
  if phase = 'pre' then
    perform set_config('qg.ci.directory_audit_token', txid_current()::text, true);
    if to_regclass('api_private.directory_schedule_audit') is not null
       or to_regprocedure('api_private.capture_directory_schedule()') is not null
       or exists(select from cron.job where jobname='directory_schedule_audit')
       or exists(select from public.admin_automations where slug='directory_schedule_audit') then
      raise exception 'Unexpected existing local directory audit objects';
    end if;
  elsif current_setting('qg.ci.directory_audit_token',true) is distinct from txid_current()::text then
    raise exception 'Directory audit pre and post must share a transaction';
  end if;

  for target in
    select * from (values
      ('directory_check_start','30 4,5 * * *',
       $job$select api_private.start_directory_check() where extract(hour from now() at time zone 'Europe/Zurich')=6$job$),
      ('directory_image_worker','5 seconds','select api_private.directory_image_worker()')
    ) as t(jobname,schedule,command)
  loop
    select count(*) into matches from cron.job where jobname=target.jobname;
    if matches > 1 then
      raise exception 'Unexpected local directory audit target job count: %',target.jobname;
    end if;
    if matches = 0 then continue; end if;
    select jobid,command,schedule,database,username,active,xmin::text xid into strict j
      from cron.job where jobname=target.jobname;
    if j.command is distinct from target.command or j.schedule is distinct from target.schedule
       or j.database is distinct from current_database() or j.username is distinct from current_user
       or j.active is distinct from false then
      raise exception 'Unexpected local directory audit target metadata: %',target.jobname;
    end if;
    -- No pg_stat_activity fields are selected or stored by this guard.
    if exists(select from pg_catalog.pg_stat_activity
      where backend_xid::text=j.xid and datname=current_database()) then
      raise exception 'Local directory audit target has a current writer';
    end if;
  end loop;

  if phase = 'pre' then return; end if;
  -- The empty table at pre can only yield two baselines. Fail closed if the
  -- historical first capture stored any session, client, actor or query hint.
  if (select count(*) from api_private.directory_schedule_audit) <> 2
     or exists(select from (values ('directory_check_start'),('directory_image_worker')) names(name)
       left join api_private.directory_schedule_audit d on d.job_name=names.name
       left join cron.job cj on cj.jobname=names.name
       where d.id is null or d.event is distinct from 'baseline'
          or (d.job_id,d.active,d.row_xid) is distinct from (cj.jobid,cj.active,cj.xmin::text)
          or d.session_pid is not null or d.session_started is not null
          or d.application is not null or d.db_role is not null or d.client is not null
          or d.query_id is not null or d.source_hint is not null or d.actor_hint is not null
          or d.candidates is not null) then
    raise exception 'Unexpected local directory audit baseline; no session metadata may be retained';
  end if;
  select count(*) into matches from cron.job where jobname='directory_schedule_audit';
  if matches <> 1 then raise exception 'Unexpected local directory audit job count'; end if;
  select jobid,command,schedule,database,username into strict j
    from cron.job where jobname='directory_schedule_audit';
  if j.command is distinct from 'select api_private.capture_directory_schedule()'
     or j.schedule is distinct from '15 seconds'
     or j.database is distinct from current_database()
     or j.username is distinct from current_user then
    raise exception 'Unexpected local directory audit job metadata';
  end if;
  select count(*) into matches from public.admin_automations where slug='directory_schedule_audit';
  if matches <> 1 then raise exception 'Unexpected local directory audit registry count'; end if;
  select enabled,schedule,action into strict a from public.admin_automations where slug='directory_schedule_audit';
  if a.enabled is distinct from true or a.schedule is distinct from '15 seconds'
     or a.action->>'type' is distinct from 'cron'
     or a.action->>'jobname' is distinct from 'directory_schedule_audit'
     or a.action->>'command' is distinct from 'select api_private.capture_directory_schedule()' then
    raise exception 'Unexpected local directory audit registry metadata';
  end if;
  perform cron.alter_job(j.jobid,active:=false);
  if not exists(select from cron.job where jobid=j.jobid and active is false) then
    raise exception 'Local directory audit job did not become inactive';
  end if;
end
$directory_audit_ci$;
