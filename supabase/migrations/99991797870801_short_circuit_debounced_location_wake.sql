-- Skip dispatch checks when an insert did not acquire the debounce lease.
CREATE OR REPLACE FUNCTION public.wake_entity_location_worker()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
 with ready as (
   select id from public.entity_location_worker_lease
   where id and until_at<=now() and dispatched_at<now()-interval '60 seconds'
   for update skip locked
 )
 update public.entity_location_worker_lease l set dispatched_at=now()
 from ready r where l.id=r.id;
 -- job_enqueue_automation raises for a slug with no row or no action.job;
 -- this runs inside a trigger, so check first rather than fail the write.
 if not found then return null; end if;
 if exists (
   select 1 from public.admin_automations
   where slug = 'entity_location_completion' and jsonb_typeof(action -> 'job') = 'object'
 ) and not exists (
   select 1 from public.runtime_jobs
   where dedupe_key = 'automation:entity_location_completion'
     and status in ('queued', 'running')
 ) then
   perform public.job_enqueue_automation('entity_location_completion');
 end if;
 return null;
end $function$;
