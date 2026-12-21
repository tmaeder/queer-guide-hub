create or replace function public.claim_entity_location_jobs(p_limit int default 20)
returns setof public.entity_location_jobs language plpgsql security definer set search_path=public,pg_temp as $$
declare n int;
begin
 update entity_location_worker_lease set until_at=now()+case when p_limit>20 then interval '3 minutes' else interval '60 seconds' end,
   claimed_at=now() where id and until_at<=now();
 if not found then return; end if;
 return query with pick as (
   select j.entity_table,j.entity_id from entity_location_jobs j
   left join venues v on j.entity_table='venues' and j.entity_id=v.id
   left join events e on j.entity_table='events' and j.entity_id=e.id
   where (j.status in ('pending','error') and j.attempts<4 and j.next_attempt_at<=now())
     or (j.status='running' and j.updated_at<now()-interval '2 minutes')
   order by
     case
       when v.review_status='approved' and v.safety_gated is not true
         and v.address ~ '[0-9]' and (v.latitude is null or v.longitude is null)
         and (nullif(btrim(v.city),'') is not null or v.city_id is not null
              or nullif(btrim(v.postal_code),'') is not null or v.address like '%,%') then 0
       when e.start_date>=now() and e.review_status<>'archived' and e.safety_gated is not true then 1
       else 2
     end,
     j.priority,j.next_attempt_at,j.entity_table,j.entity_id
   limit greatest(1,least(p_limit,50)) for update of j skip locked
 ) update entity_location_jobs j set status='running',updated_at=now()
 from pick p where j.entity_table=p.entity_table and j.entity_id=p.entity_id returning j.*;
 get diagnostics n=row_count;
 if n=0 then update entity_location_worker_lease set until_at=now() where id and claimed_at=now(); end if;
end $$;
revoke all on function public.claim_entity_location_jobs(int) from public,anon,authenticated;
grant execute on function public.claim_entity_location_jobs(int) to service_role;

create view public.entity_location_queue_health
with (security_invoker = true) as
select entity_table, status,
       count(*) as jobs,
       count(*) filter (where attempts >= 4 and status = 'error') as exhausted,
       max(updated_at) filter (where status = 'done') as last_completed_at
from public.entity_location_jobs
group by entity_table, status;

revoke all on public.entity_location_queue_health from public, anon, authenticated;
grant select on public.entity_location_queue_health to service_role;
