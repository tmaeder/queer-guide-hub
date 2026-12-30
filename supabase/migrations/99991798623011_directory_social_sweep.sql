-- Wake once per minute while unscanned records remain. Leases prevent duplicate work.
create function public.job_body_directory_social_rotation() returns jsonb
language sql stable security invoker set search_path='' as $$
 select case
 when not exists(select from public.directory_social_checks where due_at<=now()) then null
 when exists(select from public.runtime_jobs where created_at>now()-interval '3 minutes'
     and status in ('queued','running') and payload#>>'{body,mode}'='social_rotation') then null
 when exists(select from public.directory_social_checks where checked_at is null and due_at<=now())
   then '{"sweep":true}'::jsonb
 when extract(minute from now())::int%4=0 then '{}'::jsonb end
$$;

revoke all on function public.job_body_directory_social_rotation() from public,anon,authenticated;

grant execute on function public.job_body_directory_social_rotation() to service_role;

update public.admin_automations set schedule='* * * * *',
 action=jsonb_set(action,'{job,body_fn}','"job_body_directory_social_rotation"')
 where slug='directory_social_rotation';

select cron.schedule(slug,schedule,action->>'command') from public.admin_automations
 where slug='directory_social_rotation' and enabled;
