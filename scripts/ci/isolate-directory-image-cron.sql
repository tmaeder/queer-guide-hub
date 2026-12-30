-- Local snapshot replay only. The caller must execute this file and the
-- exact historical migration under one psql -1 transaction.
select set_config('qg.ci.directory_phase', :'directory_phase', true);

do $directory_image_ci$
declare
  phase text := current_setting('qg.ci.directory_phase');
  target record;
  j record;
  matches integer;
begin
  if phase not in ('daily', 'queue-pre', 'queue-post', 'backoff-pre', 'backoff-post') then
    raise exception 'Unknown local directory replay phase';
  end if;

  for target in
    select * from (values
      ('directory_check_start',
       '30 4,5 * * *',
       $job$select api_private.start_directory_check() where extract(hour from now() at time zone 'Europe/Zurich')=6$job$,
       'api_private.start_directory_check()',
       phase = 'daily', false, false),
      ('directory_check_finish',
       '35 4,5 * * *',
       $job$select api_private.finish_directory_check() where extract(hour from now() at time zone 'Europe/Zurich')=6$job$,
       'api_private.finish_directory_check()',
       phase in ('daily', 'queue-pre'), phase = 'queue-pre',
       phase in ('queue-post', 'backoff-pre', 'backoff-post')),
      ('directory_image_worker',
       '5 seconds',
       'select api_private.directory_image_worker()',
       'api_private.directory_image_worker()',
       phase in ('queue-post', 'backoff-pre', 'backoff-post'), phase = 'backoff-pre',
       phase in ('daily', 'queue-pre'))
    ) as t(jobname, expected_schedule, expected_command, predecessor, required, seed, forbidden)
  loop
    select count(*) into matches from cron.job where jobname = target.jobname;
    if matches > 1 or (target.forbidden and matches <> 0) then
      raise exception 'Unexpected local directory cron job count: %', target.jobname;
    end if;
    if target.forbidden then
      continue;
    end if;
    if matches = 0 and target.seed then
      -- An anon snapshot may contain the predecessor definition but no private
      -- cron.job rows. The insert and pause both remain uncommitted.
      if to_regprocedure(target.predecessor) is null then
        raise exception 'Missing local directory cron predecessor: %', target.jobname;
      end if;
      perform cron.schedule(target.jobname, target.expected_schedule, target.expected_command);
      matches := 1;
    end if;
    if matches = 0 then
      if target.required then
        raise exception 'Missing expected local directory cron job: %', target.jobname;
      end if;
      continue;
    end if;
    select jobid, command, schedule, database, username into strict j
    from cron.job where jobname = target.jobname;
    if j.command is distinct from target.expected_command
       or j.schedule is distinct from target.expected_schedule
       or j.database is distinct from current_database()
       or j.username is distinct from current_user then
      raise exception 'Unexpected local directory cron job metadata: %', target.jobname;
    end if;
    perform cron.alter_job(j.jobid, active := false);
    if not exists (select from cron.job where jobid = j.jobid and active is false) then
      raise exception 'Local directory cron job did not become inactive: %', target.jobname;
    end if;
  end loop;
end
$directory_image_ci$;
