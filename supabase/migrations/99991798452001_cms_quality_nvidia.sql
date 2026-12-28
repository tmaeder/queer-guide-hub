-- One switch for the scheduler and staff-triggered checks. Only an operator
-- can resume the job after the provider reports a quota or billing limit.
create or replace function public.cms_quality_running(stop_job boolean default false)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if stop_job then
  perform cron.alter_job(jobid, active:=false) from cron.job where jobname='cms_saved_quality' and active;
 end if;
 return coalesce((select active from cron.job where jobname='cms_saved_quality'),false);
end $$;
revoke all on function public.cms_quality_running(boolean) from public,anon,authenticated;
grant execute on function public.cms_quality_running(boolean) to service_role;
