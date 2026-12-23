-- gate_snapshots_refresh: run every 12 minutes again.
--
-- 99991798017234 made each run refresh only the stalest of the five gate
-- snapshots (`SELECT public.refresh_stalest_gate_snapshot();`, one statement)
-- and sized the cadence for it: 5 runs an hour, so each snapshot refreshes
-- hourly. 99991798017264, written in parallel against the old full-refresh
-- command, then set the schedule to 4 runs an hour. With one snapshot per run
-- that refreshes each snapshot only every 75 minutes, and one missed run puts
-- it at 90 minutes, exactly the PR gates' SNAPSHOT_MAX_AGE_MIN.
--
-- Back to 3-59/12: each snapshot hourly, ~72 min worst case after one miss.
-- 99991798017264's skip-fresh patch to refresh_gate_snapshots() stays; that
-- function is the manual full refresh and is no longer on the cron path.
-- Registry is canonical (sync_automations_to_cron rewrites cron.job from it);
-- cron.alter_job applies it now.

update public.admin_automations
   set schedule = '3-59/12 * * * *', updated_at = now()
 where slug = 'gate_snapshots_refresh';

do $apply$
declare
  v_jobid bigint;
begin
  select jobid into v_jobid from cron.job where jobname = 'gate_snapshots_refresh';
  if v_jobid is not null then
    perform cron.alter_job(v_jobid, schedule => '3-59/12 * * * *');
  end if;
end
$apply$;

do $verify$
begin
  if exists (
    select 1 from public.admin_automations a
      left join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
     where a.slug = 'gate_snapshots_refresh'
       and (a.schedule <> '3-59/12 * * * *'
            or (j.jobid is not null and j.schedule is distinct from a.schedule)
            or (j.jobid is not null and j.command <> 'SELECT public.refresh_stalest_gate_snapshot();'))) then
    raise exception 'P1 failed: gate_snapshots_refresh is not the 12-minute stalest refresh in registry and cron';
  end if;
end
$verify$;
