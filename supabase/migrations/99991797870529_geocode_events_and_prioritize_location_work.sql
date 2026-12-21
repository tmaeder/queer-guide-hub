alter table public.entity_location_jobs
  drop constraint entity_location_jobs_entity_table_check,
  add constraint entity_location_jobs_entity_table_check
    check (entity_table in ('events', 'venues', 'organizations', 'hotels'));

CREATE OR REPLACE FUNCTION public.apply_entity_location(p_table text, p_id uuid, p_fingerprint text, p_patch jsonb, p_source text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare r jsonb; after_row jsonb; patch jsonb:='{}'; actual_patch jsonb:='{}'; k text; v jsonb; assignments text;
begin
 if p_table not in ('organizations','venues','hotels','events') then raise exception 'Unsupported entity'; end if;
 execute format('select to_jsonb(t) from public.%I t where id=$1 for update',p_table) into r using p_id;
 if r is null or r->>'duplicate_of_id' is not null or public.entity_location_fingerprint(r)<>p_fingerprint then
   return jsonb_build_object('stale',true,'filled',0);
 end if;
 for k,v in select key,value from jsonb_each(p_patch) loop
   if k=any(array['address','city_id','country_id','postal_code','latitude','longitude','timezone','state'])
      and v<>'null'::jsonb and nullif(btrim(v#>>'{}'),'') is not null
      and nullif(btrim(r->>k),'') is null then patch:=patch||jsonb_build_object(k,v); end if;
 end loop;
 if patch='{}'::jsonb then return jsonb_build_object('filled',0,'fingerprint',public.entity_location_fingerprint(r),'row',r); end if;
 select string_agg(format('%I=p.%I',key,key),',') into assignments from jsonb_each(patch);
 execute format('update public.%I t set %s,updated_at=now() from jsonb_populate_record(null::public.%I,$1) p where t.id=$2 returning to_jsonb(t)',p_table,assignments,p_table)
 into after_row using patch,p_id;
 if after_row is null then
   insert into public.entity_location_audit(entity_table,entity_id,source,before_data,patch)
   values(p_table,p_id,p_source||':blocked_by_location_policy',r,'{}');
   return jsonb_build_object('filled',0,'blocked',true,'fingerprint',public.entity_location_fingerprint(r),'row',r);
 end if;
 for k,v in select key,value from jsonb_each(patch) loop
   if nullif(btrim(after_row->>k),'') is not null then actual_patch:=actual_patch||jsonb_build_object(k,after_row->k); end if;
 end loop;
 insert into public.entity_location_audit(entity_table,entity_id,source,before_data,patch) values(p_table,p_id,p_source,r,actual_patch);
 return jsonb_build_object('filled',(select count(*) from jsonb_object_keys(actual_patch)),'patch',actual_patch,
   'fingerprint',public.entity_location_fingerprint(after_row),'row',after_row);
end $function$;

CREATE OR REPLACE FUNCTION public.refresh_stale_entity_location_job(p_table text, p_id uuid, p_fingerprint text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare r jsonb; current_fingerprint text; complete boolean;
begin
  if p_table not in ('organizations','venues','hotels','events') then raise exception 'Unsupported entity'; end if;
  execute format('select to_jsonb(t) from public.%I t where id=$1 for update',p_table)
    into r using p_id;
  if r is not null then current_fingerprint:=public.entity_location_fingerprint(r); end if;
  complete:=r is null or r->>'duplicate_of_id' is not null or (
    r->>'country_id' is not null and r->>'city_id' is not null
    and nullif(btrim(r->>'postal_code'),'') is not null
    and r->>'latitude' is not null and r->>'longitude' is not null
    and nullif(btrim(r->>'timezone'),'') is not null);
  update public.entity_location_jobs set
    fingerprint=coalesce(current_fingerprint,fingerprint),
    status=case when complete then 'done' else 'pending' end,
    attempts=0,next_attempt_at=now(),last_error=null,updated_at=now()
  where entity_table=p_table and entity_id=p_id and fingerprint=p_fingerprint;
  return found;
end $function$;

create or replace function public.entity_location_fingerprint(p jsonb)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select md5((
    jsonb_build_array(p->'address',p->'city',p->'city_id',p->'country',p->'country_id',
      p->'postal_code',p->'latitude',p->'longitude',p->'timezone',p->'website')
    || case when p ? 'venue_id' and p ? 'is_public'
       then jsonb_build_array(p->'venue_id',p->'is_public') else '[]'::jsonb end
  )::text)
$$;

CREATE OR REPLACE FUNCTION public.enqueue_entity_location()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare p jsonb:=to_jsonb(new); f text;
begin
 if new.duplicate_of_id is not null then return null; end if;
 f:=public.entity_location_fingerprint(p);
 if new.city_id is not null and new.country_id is not null and nullif(btrim(new.postal_code),'') is not null
   and new.latitude is not null and new.longitude is not null and nullif(btrim(new.timezone),'') is not null then
   update public.entity_location_jobs j set fingerprint=f,status='done',attempts=0,
     next_attempt_at=now(),last_error=null,updated_at=now()
   where j.entity_table=tg_table_name and j.entity_id=new.id
     and (j.fingerprint<>f or j.status<>'done' or j.last_error is not null);
   return null;
 end if;
 if tg_table_name='events' then
   if p->>'venue_id' is null and (p->>'is_public' is distinct from 'true' or nullif(btrim(new.address),'') is null)
     then return null; end if;
 elsif nullif(btrim(new.address),'') is null and (new.latitude is null or new.longitude is null)
   and nullif(btrim(new.website),'') is null then
   return null;
 end if;
 insert into public.entity_location_jobs(entity_table,entity_id,fingerprint)
 values(tg_table_name,new.id,f)
 on conflict(entity_table,entity_id) do update set fingerprint=excluded.fingerprint,status='pending',attempts=0,
   priority=least(entity_location_jobs.priority,excluded.priority),
   next_attempt_at=now(),last_error=null,updated_at=now()
 where entity_location_jobs.fingerprint<>excluded.fingerprint;
 return null;
end $function$;

create trigger zz_location_enqueue
after insert or update of address, city, city_id, country, country_id, postal_code,
  latitude, longitude, timezone, venue_id, is_public on public.events
for each row execute function public.enqueue_entity_location();

create function api_private.queue_events_when_venue_is_located()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.entity_location_jobs as j (entity_table, entity_id, fingerprint)
  select 'events', e.id, public.entity_location_fingerprint(to_jsonb(e))
  from public.events e
  where e.venue_id = new.id and e.duplicate_of_id is null
    and (e.latitude is null or e.longitude is null)
  on conflict (entity_table, entity_id) do update
  set fingerprint = excluded.fingerprint, status = 'pending', priority = excluded.priority,
      attempts = 0, next_attempt_at = now(), last_error = null, updated_at = now()
  where j.status not in ('pending', 'running');
  return null;
end
$$;

revoke all on function api_private.queue_events_when_venue_is_located() from public, anon, authenticated;

create trigger queue_events_when_venue_is_located
after update of latitude, longitude on public.venues
for each row
when (new.latitude is not null and new.longitude is not null
  and (old.latitude is null or old.longitude is null) and new.duplicate_of_id is null
  and new.review_status is distinct from 'archived')
execute function api_private.queue_events_when_venue_is_located();

create function api_private.kick_due_entity_location_worker()
returns void
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if exists (
    select 1 from public.entity_location_worker_lease where id and until_at <= now()
  ) and exists (
    select 1 from public.entity_location_jobs
    where (status in ('pending', 'error') and attempts < 4 and next_attempt_at <= now())
      or (status = 'running' and updated_at < now() - interval '2 minutes')
  ) and not exists (
    select 1 from public.runtime_jobs
    where dedupe_key = 'automation:entity_location_completion' and status in ('queued', 'running')
  ) then
    perform public.job_enqueue_automation('entity_location_completion');
  end if;
end
$$;

revoke all on function api_private.kick_due_entity_location_worker() from public, anon, authenticated;

do $$
declare
  command constant text := 'select api_private.kick_due_entity_location_worker()';
begin
  if exists (select 1 from cron.job where jobname = 'entity_location_completion') then
    perform cron.schedule('entity_location_completion', '30 seconds', command);
    update public.admin_automations
    set schedule = '30 seconds', action = jsonb_set(action, '{command}', to_jsonb(command))
    where slug = 'entity_location_completion';
  end if;
end
$$;

-- Start one pass over canonical records with a location source, behind new writes.
insert into public.entity_location_jobs as j (entity_table, entity_id, fingerprint, priority)
select entity_table, entity_id, fingerprint, 20
from (
  select 'events' as entity_table, e.id as entity_id, public.entity_location_fingerprint(to_jsonb(e)) as fingerprint
  from public.events e
  where e.duplicate_of_id is null and (e.latitude is null or e.longitude is null)
    and (e.venue_id is not null or e.is_public is true and nullif(btrim(e.address), '') is not null)
  union all
  select 'venues', v.id, public.entity_location_fingerprint(to_jsonb(v))
  from public.venues v
  where v.duplicate_of_id is null and v.review_status is distinct from 'archived'
    and (v.latitude is null or v.longitude is null)
    and (nullif(btrim(v.address), '') is not null or nullif(btrim(v.website), '') is not null)
  union all
  select 'organizations', o.id, public.entity_location_fingerprint(to_jsonb(o))
  from public.organizations o
  where o.duplicate_of_id is null and (o.latitude is null or o.longitude is null)
    and (nullif(btrim(o.address), '') is not null or nullif(btrim(o.website), '') is not null)
) candidates
on conflict (entity_table, entity_id) do update
set fingerprint = excluded.fingerprint, status = 'pending', priority = excluded.priority,
    attempts = 0, next_attempt_at = now(), last_error = null, updated_at = now()
where j.status in ('done', 'no_match', 'error');

notify pgrst, 'reload schema';
