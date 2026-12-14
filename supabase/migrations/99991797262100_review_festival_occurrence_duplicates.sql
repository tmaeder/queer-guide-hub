-- An identical, already approved festival occurrence is a duplicate import.
-- Preserve the canonical event and every captured staging field.
set local lock_timeout='5s';
create function api_private.reconcile_festival_occurrence_duplicates(p_batch integer default 50,p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare r record; case_row record; after_stage jsonb; after_case jsonb; n integer:=0; closed integer:=0;
begin
 perform public.assert_admin_or_internal();
 if auth.uid() is not null then raise exception 'Internal actor required';end if;
 if exists(select 1 from public.admin_automations where slug='review_automatic_resolution' and not enabled)
 then return jsonb_build_object('skipped','paused');end if;
 if not pg_try_advisory_xact_lock(hashtext('review_festival_occurrence_duplicates'))
 then return jsonb_build_object('skipped','already_running');end if;
 for r in
  select s.id,e.id event_id,to_jsonb(s) old_stage,to_jsonb(e) old_event
  from public.ingestion_staging s
  join lateral(select * from public.events where id=s.dedup_match_id offset 0) e on true
  join public.cities ci on ci.id=e.city_id and ci.country_id=e.country_id and ci.duplicate_of_id is null
  join public.countries co on co.id=e.country_id
  where s.source_name='festival-programme' and s.source_type='festival-programme'
   and s.entity_type='event' and s.target_table='events' and s.disposition='pending'
   and s.review_status='pending_review' and s.target_record_id is null and s.reviewed_by is null
   and s.dedup_status='duplicate' and s.dedup_match_table='events'
   and ((s.reviewed_at is null and s.review_notes is null) or (
    s.review_notes='auto-autonomy:v1 approved: validation passed with warnings only'
    and exists(select 1 from public.admin_review_repairs a where a.entity_type='ingestion_staging'
     and a.entity_id=s.id and a.reason='autonomy_staging_approved'
     and a.next_value->>'review_notes'=s.review_notes and a.next_value->'reviewed_at'=to_jsonb(s.reviewed_at)
     and a.next_value->>'reviewed_by' is null)))
   and e.duplicate_of_id is null and e.programme_official and e.review_status='approved'
   and e.is_public and not coalesce(e.safety_gated,false) and e.parent_event_id is not null
   and s.normalized_data->>'sourceName'='festival-programme' and s.normalized_data->>'entityType'='event'
   and s.normalized_data->>'sourceId'=s.source_entity_id
   and s.normalized_data#>>'{metadata,source}'='festival-programme'
   and s.normalized_data->>'parent_event_id'=e.parent_event_id::text
   and s.normalized_data#>>'{metadata,edition_id}'=e.parent_event_id::text
   and lower(btrim(s.normalized_data->>'title'))=lower(btrim(e.title))
   and s.normalized_data->>'venue_name'=e.venue_name and length(btrim(e.venue_name))>=3
   and s.normalized_data#>>'{location,country}'=co.code
   and public.city_canonical_key(s.normalized_data#>>'{location,city}')=public.city_canonical_key(ci.name)
   and case when pg_input_is_valid(s.normalized_data->>'start_date','timestamptz')
    then (s.normalized_data->>'start_date')::timestamptz=e.start_date else false end
   and case when nullif(s.normalized_data->>'end_date','') is null then true
    when pg_input_is_valid(s.normalized_data->>'end_date','timestamptz')
    then (s.normalized_data->>'end_date')::timestamptz=e.end_date else false end
   and s.normalized_data->>'website'=s.normalized_data#>>'{metadata,url}'
   and substring(s.normalized_data->>'website' from '^https://([^/?#]+)')=
    substring(e.field_provenance#>>'{official_source,url}' from '^https://([^/?#]+)')
   and not api_private.ingestion_run_is_live(s.pipeline_run_id)
   and not exists(select 1 from public.content_revisions cr where cr.source_table='ingestion_staging'
    and cr.source_id=s.id and cr.actor_kind='human')
   and not exists(select 1 from api_private.ingestion_domain_queue q where q.staging_id=s.id and q.lease_expires_at>now())
   and not exists(select 1 from public.review_queue q where q.entity_type='ingestion_staging' and q.entity_id=s.id
    and (q.resolved_by is not null or q.status='pending' and (coalesce(q.details,'{}') ?|
     array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed'] or q.details->>'hard_blocker'='true')))
  order by s.created_at,s.id limit greatest(0,least(coalesce(p_batch,0),100))
  for update of s skip locked for share of e skip locked
 loop
  n:=n+1;
  if p_dry_run is distinct from false then continue;end if;
  update public.ingestion_staging s set disposition='skipped',target_record_id=r.event_id,processed_at=now(),updated_at=now(),
   dedup_details=coalesce(s.dedup_details,'{}')||jsonb_build_object('exact_occurrence',jsonb_build_object(
    'contract','festival_occurrence_duplicate:v1','event_id',r.event_id,'at',now(),'human_reviewed',false,
    'event_fingerprint',md5(r.old_event::text),'source_entity_id',s.source_entity_id)),
   review_notes='auto-dedup: exact approved festival occurrence already exists; captured source and canonical content preserved; no human review claimed'
   where s.id=r.id returning to_jsonb(s) into after_stage;
  if after_stage-array['disposition','target_record_id','processed_at','updated_at','dedup_details','review_notes'] is distinct from
   r.old_stage-array['disposition','target_record_id','processed_at','updated_at','dedup_details','review_notes']
  then raise exception 'Duplicate reconciliation changed source capture %',r.id;end if;
  if (select to_jsonb(e) from public.events e where e.id=r.event_id) is distinct from r.old_event
  then raise exception 'Duplicate reconciliation changed canonical event %',r.event_id;end if;
  insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('ingestion_staging',r.id,'festival_occurrence_duplicate:v1',r.old_stage,after_stage);
  for case_row in select c.* from public.admin_review_cases c where c.active and c.family='record'
   and c.item->>'queue_type'='staging' and c.item->>'id'=r.id::text
   and jsonb_array_length(c.members)=1 for update of c skip locked
  loop
   if public.admin_review_item('staging',r.id) is not null then continue;end if;
   update public.admin_review_cases set active=false,updated_at=now() where id=case_row.id
    returning to_jsonb(admin_review_cases) into after_case;
   insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    values('review_case',case_row.id,'festival_duplicate_case_reconciled:v1',to_jsonb(case_row),after_case);
   closed:=closed+1;
  end loop;
 end loop;
 return jsonb_build_object('dry_run',p_dry_run is distinct from false,'duplicate_imports',n,'cases_closed',closed);
end $fn$;
revoke all on function api_private.reconcile_festival_occurrence_duplicates(integer,boolean) from public,anon,authenticated;
grant execute on function api_private.reconcile_festival_occurrence_duplicates(integer,boolean) to service_role;
do $hook$
declare d text; a text:=$a$jsonb_build_object('dry_run',p_dry_run,$a$;
begin
 d:=pg_get_functiondef('api_private.run_review_automatic_resolution(integer,boolean)'::regprocedure);
 if (length(d)-length(replace(d,a,'')))/length(a)<>1 then raise exception 'Review resolution return changed';end if;
 execute replace(d,a,'jsonb_build_object(''festival_occurrence_duplicates'',api_private.reconcile_festival_occurrence_duplicates(least(v_limit,25),p_dry_run)) || '||a);
end $hook$;
