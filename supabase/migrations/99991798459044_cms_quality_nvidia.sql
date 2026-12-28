-- One switch for the scheduler and staff-triggered checks. Only an operator
-- can resume the job after the provider reports a quota or billing limit.
create table api_private.cms_quality_limit (
 singleton boolean primary key default true check(singleton),
 stopped_at timestamptz not null default now()
);
revoke all on api_private.cms_quality_limit from public,anon,authenticated;

create or replace function public.cms_quality_running(stop_job boolean default false, quota boolean default false)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if stop_job then
  perform cron.alter_job(jobid, active:=false) from cron.job where jobname='cms_saved_quality' and active;
  if found and quota then
   insert into api_private.cms_quality_limit default values
   on conflict(singleton) do update set stopped_at=now();
  elsif found then
   delete from api_private.cms_quality_limit;
  end if;
 end if;
 return coalesce((select active from cron.job where jobname='cms_saved_quality'),false);
end $$;
revoke all on function public.cms_quality_running(boolean,boolean) from public,anon,authenticated;
grant execute on function public.cms_quality_running(boolean,boolean) to service_role;
