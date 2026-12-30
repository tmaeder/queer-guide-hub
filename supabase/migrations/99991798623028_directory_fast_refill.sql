CREATE OR REPLACE FUNCTION public.job_body_directory_social_initial()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select case when exists(select from public.admin_automations where slug='directory_social_rotation' and enabled)
   and not exists(select from public.runtime_jobs where dedupe_key='automation:directory_social_initial'
     and (status in ('queued','running') or created_at>now()-case
       when status='succeeded' and payload#>>'{body,sweep}'='true'
         and finished_at-started_at<interval '35 seconds' and attempts=1
         and result#>>'{body,deferred}'='0' then interval '28 seconds'
       when status='failed' or attempts>1 then interval '3 minutes'
       else interval '55 seconds' end))
   and exists(select from public.directory_social_checks where checked_at is null and due_at<=now())
   then '{"sweep":true}'::jsonb end
$function$;

CREATE OR REPLACE FUNCTION public.job_body_directory_social_rotation()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select case
 when exists(select from public.runtime_jobs where dedupe_key='automation:directory_social_rotation'
    and (status in ('queued','running') or created_at>now()-case
       when status='succeeded' and payload#>>'{body,sweep}'='true'
         and finished_at-started_at<interval '35 seconds' and attempts=1
         and result#>>'{body,deferred}'='0' then interval '28 seconds'
       when status='failed' or attempts>1 then interval '3 minutes'
       else interval '55 seconds' end)) then null
 when exists(select from public.directory_social_checks where checked_at is null and due_at<=now())
   then '{"sweep":true}'::jsonb
 when extract(minute from now())::int%4=0 and exists(select from public.directory_social_checks where due_at<=now())
   then '{}'::jsonb end
$function$;

-- Check for a freed slot before the runtime tick. No increase to worker count or budgets.
update public.admin_automations set schedule='8 seconds'
where slug in ('directory_social_rotation','directory_social_initial');

select cron.schedule(slug,schedule,action->>'command') from public.admin_automations
where slug in ('directory_social_rotation','directory_social_initial') and enabled;
