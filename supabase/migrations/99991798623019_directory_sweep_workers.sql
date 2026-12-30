-- Let each automation lease at most one job. Stop the second consumer after initial coverage.
create or replace function public.job_body_directory_social_rotation() returns jsonb
language sql stable security invoker set search_path='' as $$
 select case
 when exists(select from public.runtime_jobs where status in ('queued','running')
    and dedupe_key='automation:directory_social_rotation') then null
 when exists(select from public.directory_social_checks where checked_at is null and due_at<=now())
   then '{"sweep":true}'::jsonb
 when extract(minute from now())::int%4=0 and exists(select from public.directory_social_checks where due_at<=now())
   then '{}'::jsonb end
$$;

create or replace function public.job_body_directory_social_initial() returns jsonb
language sql stable security invoker set search_path='' as $$
 select case when exists(select from public.admin_automations where slug='directory_social_rotation' and enabled)
   and not exists(select from public.runtime_jobs where status in ('queued','running')
     and dedupe_key='automation:directory_social_initial')
   and exists(select from public.directory_social_checks where checked_at is null and due_at<=now())
   then '{"sweep":true}'::jsonb end
$$;

update public.admin_automations set schedule='* * * * *',
 description=case when slug='directory_social_initial' then 'Second consumer during initial coverage. Stops when primary is disabled or all listings scanned.' else description end
 where slug in ('directory_social_rotation','directory_social_initial');

select cron.schedule(slug,schedule,action->>'command') from public.admin_automations
where slug in ('directory_social_rotation','directory_social_initial') and enabled;
