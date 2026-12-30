-- Local-only containment for the recovered stale directory scheduler repair.
-- The exact historical SQL must run between pre and post in one transaction.
select set_config('qg.ci.directory_restore_phase', :'directory_restore_phase', true);

do $directory_restore_ci$
declare
  phase text := current_setting('qg.ci.directory_restore_phase');
  target record;
  j record;
  matches integer;
  key text;
begin
  if phase not in ('pre', 'post') then
    raise exception 'Unknown local directory restore replay phase';
  end if;
  for target in
    select * from (values
      ('directory_check_start',
       '30 4,5 * * *',
       $job$select api_private.start_directory_check() where extract(hour from now() at time zone 'Europe/Zurich')=6$job$),
      ('directory_image_worker',
       '5 seconds',
       'select api_private.directory_image_worker()')
    ) as t(jobname, expected_schedule, expected_command)
  loop
    key := 'qg.ci.restore_' || target.jobname;
    select count(*) into matches from cron.job where jobname = target.jobname;
    if matches > 1 then
      raise exception 'Unexpected local directory restore job count: %', target.jobname;
    end if;
    if phase = 'pre' then
      perform set_config(key, matches::text, true);
    elsif current_setting(key, true) is distinct from matches::text then
      raise exception 'Local directory restore job cardinality changed: %', target.jobname;
    end if;
    -- Anonymous snapshots can contain no cron rows: the original is then a no-op.
    if matches = 0 then continue; end if;
    select jobid, command, schedule, database, username into strict j
      from cron.job where jobname = target.jobname;
    if j.command is distinct from target.expected_command
       or j.schedule is distinct from target.expected_schedule
       or j.database is distinct from current_database()
       or j.username is distinct from current_user then
      raise exception 'Unexpected local directory restore job metadata: %', target.jobname;
    end if;
    perform cron.alter_job(j.jobid, active := false);
    if not exists (select from cron.job where jobid = j.jobid and active is false) then
      raise exception 'Local directory restore job did not become inactive: %', target.jobname;
    end if;
  end loop;
end
$directory_restore_ci$;
