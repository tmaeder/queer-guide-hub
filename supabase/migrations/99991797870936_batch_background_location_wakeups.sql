-- Bulk inserts already dispatch once through the statement trigger.
create or replace trigger wake_reopened_location_worker
after update of fingerprint, status on public.entity_location_jobs
for each row
when (new.status = 'pending' and new.priority < 20
  and (old.status is distinct from new.status or old.fingerprint is distinct from new.fingerprint))
execute function public.wake_entity_location_worker();
