-- Replace the two stale scheduler handles once. Leave the registered commands,
-- daily Zurich schedule and the worker's normal idle state intact.
do $restore$
declare
  job record;
  new_id bigint;
  pending boolean;
begin
  if not exists(select from cron.job where (jobid,jobname) in
    ((3519,'directory_check_start'),(3522,'directory_image_worker'))) then
    return;
  end if;
  if not pg_try_advisory_xact_lock(71621501) then
    raise exception 'Directory image check is busy';
  end if;
  if exists(select from public.admin_automation_maintenance where active) then
    raise exception 'Automation maintenance is active';
  end if;
  select exists(select from api_private.directory_image_queue
    where request_id is not null or checked_on is null or checked_on < queued_on)
    into pending;

  for job in
    select j.jobid, j.jobname, j.schedule, j.command
    from cron.job j join public.admin_automations a on a.slug=j.jobname
    where (j.jobid,j.jobname) in ((3519,'directory_check_start'),(3522,'directory_image_worker'))
      and j.username=current_user and j.database=current_database()
      and a.enabled and a.lifecycle_state='active' and j.schedule=a.schedule
      and j.command=public.admin_automation_effective_command(a.slug,a.action->>'command')
  loop
    perform cron.unschedule(job.jobid);
    new_id := cron.schedule(job.jobname,job.schedule,job.command);
    if job.jobname='directory_image_worker' and not pending then
      perform cron.alter_job(new_id,active:=false);
    end if;
  end loop;
  if exists(select from cron.job where (jobid,jobname) in
    ((3519,'directory_check_start'),(3522,'directory_image_worker'))) then
    raise exception 'Directory job configuration changed during repair';
  end if;
end;
$restore$;
