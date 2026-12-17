-- Euro+ city-only cells are source captures without an identifiable event.
set lock_timeout='5s';

create function api_private.europlus_city_placeholder(s public.ingestion_staging)
returns boolean language sql immutable set search_path='' as $fn$
 select coalesce(s.source_name='europlus-fetish-calendar' and s.source_type='europlus-fetish-calendar'
  and s.entity_type='event' and s.target_table='events'
  and s.raw_data->'review_reasons' ? 'Event title absent; source cell contains city only'
  and nullif(btrim(s.raw_data->>'city'),'') is not null
  and nullif(btrim(s.raw_data->>'title'),'') is null and nullif(btrim(s.raw_data->>'name'),'') is null
  and nullif(btrim(s.normalized_data->>'title'),'') is null and nullif(btrim(s.normalized_data->>'name'),'') is null
  and s.normalized_data->>'linked_source_verification' is null,false)
$fn$;

create function api_private.retire_europlus_city_placeholders(p_batch integer default 100,p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare r public.ingestion_staging; candidate public.admin_review_cases; after_row jsonb; after_case jsonb;
 retired integer:=0; prior_visible integer:=0; visible_ids uuid[];
 holds constant text[]:=array['manual_hold','manual_review_required','requires_confirm','force_review',
  'human_reviewed','governance_resolution','hard_blocker','requires_editorial_review'];
begin
 perform public.assert_admin_or_internal();
 if auth.uid() is not null then raise exception 'Internal actor required';end if;
 if p_batch is null or p_batch not between 0 and 150 or p_dry_run is null then raise exception 'Invalid placeholder batch';end if;
 if exists(select 1 from public.admin_automations where slug in ('review_automatic_resolution','review_europlus_city_placeholders') and not enabled)
 then return jsonb_build_object('skipped','paused');end if;
 if not pg_try_advisory_xact_lock(hashtext('review_europlus_city_placeholders'))
 then return jsonb_build_object('skipped','already_running');end if;
 select array(select source_id from api_private.review_grouped_snapshot_rows where needs_human and queue_type='staging') into visible_ids;
 for r in select s.* from public.ingestion_staging s
  where s.source_name='europlus-fetish-calendar' and s.source_type='europlus-fetish-calendar'
   and s.review_status='pending_review' and s.disposition='pending' and s.ai_validation_status='needs_review'
   and s.target_record_id is null and s.dedup_match_id is null and s.reviewed_by is null and s.reviewed_at is null
   and s.review_notes='No independently verified event identity and date'
   and api_private.europlus_city_placeholder(s)
   and not (coalesce(s.raw_data,'{}') ?| holds or coalesce(s.raw_data->'metadata','{}') ?| holds
    or coalesce(s.normalized_data,'{}') ?| holds or coalesce(s.normalized_data->'metadata','{}') ?| holds
    or coalesce(s.enriched_data,'{}') ?| holds or coalesce(s.enriched_data->'metadata','{}') ?| holds
    or coalesce(s.classification_result,'{}') ?| holds)
   and not exists(select 1 from public.review_queue q where q.entity_type in ('staging','ingestion_staging') and q.entity_id=s.id
    and q.status='pending' and(q.resolved_by is not null or coalesce(q.details,'{}') ?| holds))
  order by coalesce(s.id=any(visible_ids),false) desc,s.created_at,s.id limit p_batch for update of s skip locked
 loop
  select c.* into candidate from public.admin_review_cases c where c.case_key='staging:'||r.id and c.active for update skip locked;
  if candidate.id is null then
   if exists(select 1 from public.admin_review_cases c where c.case_key='staging:'||r.id and c.active) then continue;end if;
  elsif candidate.family is distinct from 'record'
   or candidate.item->>'risk' is distinct from 'integrity'
   or candidate.item->>'id' is distinct from r.id::text or candidate.item->>'queue_type' is distinct from 'staging'
   or candidate.members is distinct from jsonb_build_array(candidate.members->0)
   or candidate.members#>>'{0,id}' is distinct from r.id::text or candidate.members#>>'{0,queue_type}' is distinct from 'staging'
   or candidate.item ?| holds or coalesce(candidate.item->'meta','{}') ?| holds or coalesce(candidate.item->'risk_flags','{}') ?| holds
   or coalesce(candidate.members->0,'{}') ?| holds or coalesce(candidate.members#>'{0,meta}','{}') ?| holds
   or coalesce(candidate.members#>'{0,risk_flags}','{}') ?| holds
   or exists(select 1 from public.admin_review_automation_jobs j where j.case_id=candidate.id and j.fingerprint=candidate.fingerprint
    and j.status='running' and j.lease_expires_at>now())
  then continue;end if;
  if exists(select 1 from public.admin_review_cases other where other.active and other.id is distinct from candidate.id
   and jsonb_path_query_array(other.members,'$[*].id') ? r.id::text) then continue;end if;

  retired:=retired+1;
  if r.id=any(visible_ids) then prior_visible:=prior_visible+1;end if;
  if p_dry_run then continue;end if;
  update public.ingestion_staging set review_status='rejected',disposition='rejected',reviewed_at=now(),updated_at=now(),
   review_notes='Automatically retired: Europlus calendar cell contains a city and has no event title'
   where id=r.id;
  select to_jsonb(s) into after_row from public.ingestion_staging s where s.id=r.id;
  if after_row->>'review_status' is distinct from 'rejected' or after_row->>'disposition' is distinct from 'rejected'
   or after_row-array['review_status','disposition','reviewed_at','review_notes','updated_at'] is distinct from
    to_jsonb(r)-array['review_status','disposition','reviewed_at','review_notes','updated_at']
  then raise exception 'City-only retirement changed source facts for %',r.id;end if;
  insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('ingestion_staging',r.id,'europlus_city_only_capture:v1',to_jsonb(r),after_row);
  if candidate.id is not null then
   update public.admin_review_cases c set active=false,updated_at=now()
    where c.id=candidate.id and c.fingerprint=candidate.fingerprint returning to_jsonb(c) into after_case;
   if not found or after_case->>'active' is distinct from 'false' then raise exception 'City-only case changed during retirement';end if;
   insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    values('review_case',candidate.id,'europlus_city_only_case:v1',to_jsonb(candidate),after_case);
  end if;
 end loop;
 return jsonb_build_object('dry_run',p_dry_run,'eligible',retired,'previously_visible',prior_visible,
  'items_changed',case when p_dry_run then 0 else retired end);
end $fn$;

-- New title-bearing source data can re-enter the ordinary validation queue.
create function api_private.reopen_named_europlus_event()
returns trigger language plpgsql security definer set search_path='' as $fn$
begin
 if new.source_name='europlus-fetish-calendar' and new.source_type='europlus-fetish-calendar'
  and new.entity_type='event' and new.target_table='events' and new.target_record_id is null
  and new.reviewed_by is null and new.reviewed_at is not distinct from old.reviewed_at
  and new.review_notes is not distinct from old.review_notes and new.review_status='rejected' and new.disposition='rejected'
  and not coalesce(new.raw_data->'review_reasons' ? 'Event title absent; source cell contains city only',false)
  and coalesce(nullif(btrim(new.raw_data->>'name'),''),nullif(btrim(new.raw_data->>'title'),''),
   nullif(btrim(new.normalized_data->>'name'),''),nullif(btrim(new.normalized_data->>'title'),'')) is not null
 then
  new.review_status:='pending_review'; new.disposition:='pending'; new.reviewed_at:=null;
  new.ai_validation_status:='needs_review'; new.review_notes:='Source now supplies an event title. Verify the event and date.';
 end if;
 return new;
end $fn$;

create trigger reopen_named_europlus_event before update of raw_data,normalized_data on public.ingestion_staging
 for each row when (old.review_status='rejected' and old.disposition='rejected' and old.reviewed_by is null
  and old.review_notes='Automatically retired: Europlus calendar cell contains a city and has no event title')
 execute function api_private.reopen_named_europlus_event();

revoke all on function api_private.europlus_city_placeholder(public.ingestion_staging),
 api_private.retire_europlus_city_placeholders(integer,boolean),api_private.reopen_named_europlus_event()
 from public,anon,authenticated,service_role;
grant execute on function api_private.retire_europlus_city_placeholders(integer,boolean) to service_role;

insert into public.admin_automations(slug,name,description,managed_by,enabled,trigger,schedule,action,lifecycle_state)
values('review_europlus_city_placeholders','Retire untitled Europlus calendar captures',
 'Retires city-only staging captures. A later event title reopens validation.', 'system',true,'{"type":"schedule"}','*/5 * * * *',
 '{"type":"cron","jobname":"review_europlus_city_placeholders","fn":"api_private.retire_europlus_city_placeholders","command":"set statement_timeout=''40s''; select api_private.retire_europlus_city_placeholders(100,false);"}', 'active');
select cron.schedule(slug,schedule,public.admin_automation_effective_command(slug,action->>'command'))
 from public.admin_automations where slug='review_europlus_city_placeholders';
reset lock_timeout;
