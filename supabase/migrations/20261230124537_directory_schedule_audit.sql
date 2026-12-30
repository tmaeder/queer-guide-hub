-- Object audit is scoped to postgres sessions in this database. Avoid logging SQL and bind values.
do $audit$
begin
  if current_setting('pgaudit.role',true) is null then
    return; -- local CI without preloaded pgAudit
  end if;
  if current_setting('pgaudit.role') not in ('','qg_directory_audit') or current_setting('pgaudit.log') <> 'none' then
    raise exception 'Existing pgAudit configuration needs review';
  end if;
  if not exists (select from pg_roles where rolname='qg_directory_audit') then
    create role qg_directory_audit nologin noinherit;
  end if;
  grant select on cron.job to qg_directory_audit;
  execute format('alter role postgres in database %I set pgaudit.log_statement = off',current_database());
  execute format('alter role postgres in database %I set pgaudit.role = %L',current_database(),'qg_directory_audit');
end;
$audit$;

-- pg_cron owns cron.job. Track committed versions, including an off/on cycle
-- between samples. xmin links each version to the pgAudit transaction ID.
create table api_private.directory_schedule_audit (
  id bigint generated always as identity primary key,
  observed_at timestamptz not null default clock_timestamp(),
  job_name text not null,
  job_id bigint,
  active boolean,
  row_xid text,
  event text not null,
  session_pid int,
  session_started timestamptz,
  application text,
  db_role text,
  client inet,
  query_id bigint,
  source_hint text,
  actor_hint text,
  candidates jsonb
);
revoke all on api_private.directory_schedule_audit from public,anon,authenticated;
create index directory_schedule_latest on api_private.directory_schedule_audit(job_name,id desc);

create function api_private.capture_directory_schedule()
returns void language plpgsql set search_path='' as $fn$
declare
  observed record;
  prior api_private.directory_schedule_audit%rowtype;
  kind text;
  candidates jsonb;
  writer record;
begin
  if not pg_try_advisory_xact_lock(71621502) then return; end if;
  for observed in
    select names.name,j.jobid,j.active,j.xmin::text xid
    from (values ('directory_check_start'),('directory_image_worker')) names(name)
    left join cron.job j on j.jobname=names.name
      and j.database=current_database() and j.username=current_user
  loop
    select * into prior from api_private.directory_schedule_audit
      where job_name=observed.name order by id desc limit 1;
    if found and (prior.job_id,prior.active,prior.row_xid) is not distinct from
      (observed.jobid,observed.active,observed.xid) then continue; end if;
    kind := case
      when prior.id is null then 'baseline'
      when observed.jobid is null then 'removed'
      when prior.job_id is distinct from observed.jobid then 'replaced'
      when prior.active=observed.active then 'updated'
      when observed.active then 'enabled'
      when observed.name='directory_image_worker' and exists (
        select from api_private.directory_check_runs
          where checked_at>clock_timestamp()-interval '1 minute'
      ) and not exists (
        select from api_private.directory_image_queue
        where request_id is not null or checked_on is null or checked_on<queued_on
      ) then 'worker_idle'
      else 'paused' end;

    -- Only attach a backend if its transaction matches, never by proximity alone.
    select pid,backend_start,application_name,usename,client_addr,query_id,
      substring(query from '-- source: ([A-Za-z0-9 /_.-]{1,64})') as source,
      substring(query from '-- user: ([A-Za-z0-9:_-]{1,80})') as actor
      into writer from pg_catalog.pg_stat_activity
      where backend_xid::text=observed.xid and datname=current_database() limit 1;

    candidates := null;
    if kind in ('paused','removed','replaced','updated') then
      -- Aggregates are investigative leads only. Never store raw queries or credentials.
      select jsonb_agg(to_jsonb(s)) into candidates from (
        select queryid::text,userid::regrole::text as db_role,calls,stats_since,
          case when query ilike '%pause_exact%' then 'pause_exact'
            when query ilike '%cron.alter_job%' then 'alter_job'
            when query ilike '%cron.unschedule%' then 'unschedule'
            else 'scheduler_check' end as operation,
          substring(query from '-- source: ([A-Za-z0-9 /_.-]{1,64})') as source,
          substring(query from '-- user: ([A-Za-z0-9:_-]{1,80})') as actor
        from extensions.pg_stat_statements
        where dbid=(select oid from pg_database where datname=current_database())
          and query ~* '(pause_exact|cron[.](alter_job|unschedule)|md5[(]command[)] hash)'
          and query not ilike '%pg_stat_statements%'
        order by stats_since desc limit 25
      ) s;
      raise log 'directory_schedule_change event=% name=% job=% xid=%',
        kind,observed.name,observed.jobid,observed.xid;
    end if;
    insert into api_private.directory_schedule_audit
      (job_name,job_id,active,row_xid,event,session_pid,session_started,application,
       db_role,client,query_id,source_hint,actor_hint,candidates)
    values(observed.name,observed.jobid,observed.active,observed.xid,kind,
       writer.pid,writer.backend_start,writer.application_name,writer.usename,
       writer.client_addr,writer.query_id,writer.source,writer.actor,candidates);
  end loop;
end;
$fn$;
revoke all on function api_private.capture_directory_schedule() from public,anon,authenticated;
select api_private.capture_directory_schedule();
select cron.schedule('directory_schedule_audit','15 seconds','select api_private.capture_directory_schedule()');
insert into public.admin_automations
  (slug,name,description,managed_by,enabled,trigger,conditions,action,schedule,lifecycle_state)
select jobname,'Directory schedule audit','Track changes to the daily directory check and its worker.',
  'system',true,'{"type":"schedule"}','[]',
  jsonb_build_object('type','cron','jobname',jobname,'command',command),schedule,'active'
from cron.job where jobname='directory_schedule_audit'
on conflict(slug) do nothing;
