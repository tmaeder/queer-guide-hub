-- Wake once per minute while unscanned records remain. Leases prevent duplicate work.
create or replace function public.job_body_directory_social_rotation() returns jsonb
language sql stable security invoker set search_path='' as $$
 select case
 when not exists(select from public.directory_social_checks where due_at<=now()) then null
 -- A pending job prevents another enqueue. Allow one follow-up during a long scan.
 when (select coalesce(bool_or(status='queued'),false) or count(*)>=2
   from public.runtime_jobs where created_at>now()-interval '3 minutes'
   and status in ('queued','running') and payload#>>'{body,mode}'='social_rotation') then null
 when exists(select from public.directory_social_checks where checked_at is null and due_at<=now())
   then '{"sweep":true}'::jsonb
 when extract(minute from now())::int%4=0 then '{}'::jsonb end
$$;

revoke all on function public.job_body_directory_social_rotation() from public,anon,authenticated;

grant execute on function public.job_body_directory_social_rotation() to service_role;
