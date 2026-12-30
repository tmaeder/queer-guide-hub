-- Runtime permits only one outstanding invocation per automation. Stagger two
-- independent consumers of the same SKIP LOCKED queue during initial coverage.
create function public.job_body_directory_social_initial() returns jsonb
language sql stable security invoker set search_path='' as $$
 select case when exists(select from public.admin_automations where slug='directory_social_rotation' and enabled)
   and public.job_body_directory_social_rotation()->>'sweep'='true'
   then '{"sweep":true}'::jsonb end
$$;

revoke all on function public.job_body_directory_social_initial() from public,anon,authenticated;

grant execute on function public.job_body_directory_social_initial() to service_role;

update public.admin_automations set schedule='*/2 * * * *' where slug='directory_social_rotation';

insert into public.admin_automations(slug,name,description,managed_by,enabled,trigger,conditions,action,schedule,lifecycle_state)
select 'directory_social_initial','Initial directory social coverage',
 'Alternate with public social checks while unscanned listings remain. Stops when parent is disabled or coverage is complete.',
 managed_by,enabled,trigger,conditions,action||jsonb_build_object('jobname','directory_social_initial',
 'command',$cmd$select public.job_enqueue_automation('directory_social_initial')$cmd$,
 'job',jsonb_set(action->'job','{body_fn}','"job_body_directory_social_initial"')),
 '1-59/2 * * * *',lifecycle_state
from public.admin_automations where slug='directory_social_rotation';

select cron.schedule(slug,schedule,action->>'command') from public.admin_automations
where slug in ('directory_social_rotation','directory_social_initial') and enabled;
