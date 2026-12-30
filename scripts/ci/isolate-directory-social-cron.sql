-- Local-only guard for the exact recovered directory social migration.
-- Run before and after that migration in a single psql -1 transaction.
select set_config('qg.ci.directory_social_phase', :'directory_social_phase', true);

do $directory_social_ci$
declare
  phase text := current_setting('qg.ci.directory_social_phase');
  target record;
  j record;
  matches integer;
begin
  if phase not in ('pre', 'post') then
    raise exception 'Unknown local directory social replay phase';
  end if;
  for target in
    select * from (values
      ('directory_social_inventory', '37 2 * * *',
       'select api_private.refresh_directory_social_scope()'),
      ('directory_social_rotation', '*/4 * * * *',
       'select public.job_enqueue_automation(''directory_social_rotation'')')
    ) as t(jobname, expected_schedule, expected_command)
  loop
    select count(*) into matches from cron.job where jobname = target.jobname;
    if matches > 1 or (phase = 'post' and matches <> 1) then
      raise exception 'Unexpected local directory social job count: %', target.jobname;
    end if;
    if matches = 0 then continue; end if;
    select jobid, command, schedule, database, username into strict j
      from cron.job where jobname = target.jobname;
    if j.command is distinct from target.expected_command
       or j.schedule is distinct from target.expected_schedule
       or j.database is distinct from current_database()
       or j.username is distinct from current_user then
      raise exception 'Unexpected local directory social job metadata: %', target.jobname;
    end if;
    perform cron.alter_job(j.jobid, active := false);
    if not exists (select from cron.job where jobid = j.jobid and active is false) then
      raise exception 'Local directory social job did not become inactive: %', target.jobname;
    end if;
  end loop;
end
$directory_social_ci$;
