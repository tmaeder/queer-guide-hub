-- Retire unsupported queer-friendly and redundant Tour import hints without editing assignments.
-- Source-backed proposals and evidence that arrives later use native review.
create function api_private.unsupported_friendly_hint(p_type text,p_label text,p_tag uuid,p_metadata jsonb)
returns boolean language sql immutable set search_path='' return
 coalesce(p_type in('venue','organization') and p_label='queer-friendly' and p_tag is not null
  and p_metadata->>'origin'='imported-tag' and p_metadata->>'raw_label'=p_label,false);

create function api_private.friendly_hint_has_source(p_type text,p_id uuid,p_metadata jsonb)
returns boolean language sql stable set search_path='' as $fn$
 select nullif(btrim(p_metadata->>'source_url'),'') is not null
  or nullif(btrim(p_metadata->>'excerpt'),'') is not null
  or exists (select 1 from api_private.jev_record(case p_type when 'venue' then 'venues' else 'organizations' end,p_id,false) e
    where nullif(btrim(e->>'website'),'') is not null or nullif(btrim(e->>'source_url'),'') is not null)
$fn$;

create function api_private.redundant_tour_import_hint(p_type text,p_label text,p_tag uuid,p_metadata jsonb)
returns boolean language sql immutable set search_path='' return
 coalesce(p_type='event' and p_label='tour' and p_tag is not null
  and p_metadata->>'origin'='imported-tag' and p_metadata->>'raw_label'=p_label,false);

create function api_private.redundant_tour_import_source(p_event uuid)
returns jsonb language sql set search_path='' as $fn$
 select jsonb_build_object('source_id',d.id,'source_url',d.source_url,'source_key',d.source_key,'checked_at',d.checked_at)
 from public.events e join public.tour_departures d on d.event_id=e.id and d.source_key=e.external_id
 where e.id=p_event and e.event_type='tour' and e.data_source='trips-tours'
  and d.tour_type='group_trip' and d.published and d.source_url like 'https://%'
  and (e.website=d.source_url or e.ticket_url=d.source_url)
  and e.field_provenance#>>'{tour_import,source_url}'=d.source_url
  and e.field_provenance#>>'{tour_import,date_precision}'='day'
  and case when pg_input_is_valid(e.field_provenance#>>'{tour_import,checked_at}','timestamptz') then
   (e.field_provenance#>>'{tour_import,checked_at}')::timestamptz=d.checked_at else false end
  and (e.start_date at time zone 'UTC')::date=d.starts_on
  and (e.end_date at time zone 'UTC')::date=d.ends_on
  and not exists (select 1 from public.content_revisions h where h.source_table='events' and h.source_id=e.id
   and h.actor_kind='human' and h.changed_fields && array['event_type','tags','website','ticket_url','start_date','end_date'])
 for share of d skip locked
$fn$;
revoke all on function api_private.unsupported_friendly_hint(text,text,uuid,jsonb),
 api_private.friendly_hint_has_source(text,uuid,jsonb),
 api_private.redundant_tour_import_hint(text,text,uuid,jsonb),
 api_private.redundant_tour_import_source(uuid) from public,anon,authenticated,service_role;

-- Retirement may preserve a canonical label that has no automatic assignment
-- rule. Keep the existing mapping requirement for unmappable hints.
do $target$
declare
 definition text:=pg_get_functiondef('api_private.unmapped_import_tag_target(text,uuid,text,boolean)'::regprocedure);
 signature text:='p_lock boolean DEFAULT false)';
 rule_check text:='not exists(select 1 from public.entity_tag_rules where tag_id=mapping)';
begin
 if strpos(definition,signature)=0 or strpos(definition,rule_check)=0 then
  raise exception 'Import hint target contract changed';
 end if;
 definition:=replace(definition,signature,'p_lock boolean, p_retire_mapped_hint boolean)');
 definition:=replace(definition,rule_check,
  '(not (p_retire_mapped_hint and (p_label=''queer-friendly'' or (p_label=''tour'' and t.publication_role=''utility''))) and '||rule_check||')');
 execute definition;
end $target$;
revoke all on function api_private.unmapped_import_tag_target(text,uuid,text,boolean,boolean)
 from public,anon,authenticated,service_role;

create or replace function api_private.unmapped_import_tag_target(p_type text,p_id uuid,p_label text,p_lock boolean default false)
returns jsonb language sql security definer set search_path='' return
 api_private.unmapped_import_tag_target(p_type,p_id,p_label,p_lock,false);

create or replace function api_private.enqueue_unmapped_import_tag() returns trigger
language plpgsql security definer set search_path='' as $fn$
begin
 if new.source='entity-tag-rules-v1' and (
  (new.tag_id is null and new.metadata->>'origin'='imported-tag' and
   (new.status='pending' or(new.status='superseded' and new.metadata#>>'{review_resolution,policy}'='unmapped_import_tag:v1')))
  or (api_private.unsupported_friendly_hint(new.entity_type,new.suggested_tag_name,new.tag_id,new.metadata) and
   (new.status='pending' or(new.status='superseded' and new.metadata#>>'{review_resolution,policy}'='unsupported_friendly_hint:v1')))
  or (new.status='pending' and api_private.redundant_tour_import_hint(new.entity_type,new.suggested_tag_name,new.tag_id,new.metadata)))
 then insert into api_private.unmapped_import_tag_checks(suggestion_id) values(new.id) on conflict do nothing;end if;
 return null;
end $fn$;

do $patch$
declare
 definition text:=pg_get_functiondef('api_private.reconcile_unmapped_import_tags(integer,boolean)'::regprocedure);
 change record;
begin
 for change in select * from (values
  ($old$examined integer:=0;$old$,$new$friendly_hint boolean;tour_hint boolean;mapped_hint boolean;
 has_source boolean;policy text;retirement_reason text;tour_source jsonb;
 examined integer:=0;$new$),
  ($old$  if s.id is null then continue;end if;$old$,
   $new$  if s.id is null then continue;end if;
  friendly_hint:=api_private.unsupported_friendly_hint(s.entity_type,s.suggested_tag_name,s.tag_id,s.metadata);
  tour_hint:=api_private.redundant_tour_import_hint(s.entity_type,s.suggested_tag_name,s.tag_id,s.metadata);
  mapped_hint:=friendly_hint or tour_hint;
  tour_source:=null;
  policy:=case when friendly_hint then 'unsupported_friendly_hint:v1' when tour_hint then 'redundant_tour_import_hint:v1'
   else 'unmapped_import_tag:v1' end;
  retirement_reason:=case when friendly_hint then 'auto-resolution: missing publisher evidence; existing tags preserved'
   when tour_hint then 'auto-resolution: verified Tour classification already covers this proposal; existing tags preserved'
   else 'auto-resolution: no approved canonical mapping; existing tags preserved' end;
  if mapped_hint and not p_dry_run then
   update api_private.unmapped_import_tag_checks set next_check_at=now()+interval '1 hour' where suggestion_id=s.id;
  end if;$new$),
  ($old$s.metadata#>>'{review_resolution,policy}'='unmapped_import_tag:v1'$old$,
   $new$s.metadata#>>'{review_resolution,policy}'=policy$new$),
  ($old$s.reason='auto-resolution: no approved canonical mapping; existing tags preserved'$old$,
   $new$s.reason=retirement_reason$new$),
  ($old$or s.tag_id is not null$old$,$new$or (s.tag_id is not null and not mapped_hint)$new$),
  ($old$s.entity_type,s.entity_id,s.suggested_tag_name,not p_dry_run)$old$,
   $new$s.entity_type,s.entity_id,s.suggested_tag_name,not p_dry_run,mapped_hint)$new$),
  ($old$s.entity_type,s.entity_id,s.suggested_tag_name,true) is distinct from proof$old$,
   $new$s.entity_type,s.entity_id,s.suggested_tag_name,true,mapped_hint) is distinct from proof$new$),
  ($old$  if not coalesce(own_retirement,false) and mapping is null then retired:=retired+1;$old$,
   $new$  if friendly_hint then
   if mapping is distinct from s.tag_id then continue;end if;
   has_source:=api_private.friendly_hint_has_source(s.entity_type,s.entity_id,s.metadata);
   if own_retirement then
    if not has_source then continue;end if;
   elsif has_source or not exists (
    select 1 from public.admin_review_cases candidate
    join public.admin_review_automation_jobs j on j.case_id=candidate.id and j.fingerprint=candidate.fingerprint
    where candidate.active and candidate.case_key='tags:'||s.id and candidate.item->>'risk' is distinct from 'safety'
     and j.status='blocked' and j.review_block_reason='missing_source_url'
   ) then continue;end if;
  elsif tour_hint then
   if own_retirement or mapping is distinct from s.tag_id or not exists (
    select 1 from public.admin_review_cases candidate
    join public.admin_review_automation_jobs j on j.case_id=candidate.id and j.fingerprint=candidate.fingerprint
    where candidate.active and candidate.case_key='tags:'||s.id and candidate.item->>'risk' is distinct from 'safety'
     and j.status='blocked' and j.review_block_reason='insufficient_confidence'
   ) then continue;end if;
   tour_source:=api_private.redundant_tour_import_source(s.entity_id);
   if tour_source is null then continue;end if;
  end if;
  if not coalesce(own_retirement,false) and (mapped_hint or mapping is null) then retired:=retired+1;$new$),
  ($old$  if mapping is null then
   update public.tag_suggestions set status='superseded',reviewed_at=now(),
    reason='auto-resolution: no approved canonical mapping; existing tags preserved',
    metadata=metadata||jsonb_build_object('review_resolution',proof||jsonb_build_object('at',now(),'human_reviewed',false,
     'scope','Unmappable machine hint only; existing tags unchanged; reopen when approved mapping becomes available'))$old$,
   $new$  if not coalesce(own_retirement,false) then
   update public.tag_suggestions set status='superseded',reviewed_at=now(),reason=retirement_reason,
    metadata=metadata||jsonb_build_object('review_resolution',proof||jsonb_build_object('policy',policy,'at',now(),'human_reviewed',false,
     'scope',case when friendly_hint then 'Retire unsupported machine proposal. Reopen when source evidence arrives.'
      when tour_hint then 'Retire redundant proposal. The operator-backed Tour listing and existing tags remain in place.'
      else 'Unmappable machine hint only; existing tags unchanged; reopen when approved mapping becomes available' end)
     ||case when tour_hint then jsonb_build_object('tour_source',tour_source) else '{}'::jsonb end)$new$),
  ($old$'policy','unmapped_import_tag:v1',$old$,$new$'policy',policy,$new$),
  ($old$case when mapping is null then 'superseded' else 'pending' end$old$,
   $new$case when own_retirement then 'pending' else 'superseded' end$new$),
  ($old$after_source->>'tag_id' is distinct from mapping::text$old$,
   $new$after_source->>'tag_id' is distinct from (case when own_retirement then mapping else s.tag_id end)::text$new$),
  ($old$values('tag_suggestion',s.id,'unmapped_import_tag:v1',$old$,
   $new$values('tag_suggestion',s.id,policy,$new$),
  ($old$  if mapping is not null then delete from api_private.unmapped_import_tag_checks$old$,
   $new$  if own_retirement then delete from api_private.unmapped_import_tag_checks$new$),
  ($old$values('review_case',c.id,'unmapped_import_tag_case:v1',$old$,
   $new$values('review_case',c.id,case when friendly_hint then 'unsupported_friendly_hint_case:v1'
     when tour_hint then 'redundant_tour_import_hint_case:v1' else 'unmapped_import_tag_case:v1' end,$new$),
  ($old$   closed:=closed+1;
  end loop;$old$,$new$   closed:=closed+1;
  end loop;
  if tour_hint then delete from api_private.unmapped_import_tag_checks where suggestion_id=s.id;end if;$new$)
 ) as edits(before_sql,after_sql) loop
  if strpos(definition,change.before_sql)=0 then
   raise exception 'Import hint contract changed near %',left(change.before_sql,80);
  end if;
  definition:=replace(definition,change.before_sql,change.after_sql);
 end loop;
 execute definition;
end $patch$;

do $producer$
declare
 definition text:=pg_get_functiondef('api_private.queue_entity_tag(text,uuid,uuid,text,jsonb)'::regprocedure);
 archived text:=$a$tag_suggestions.status='superseded' AND tag_suggestions.metadata#>>'{review_resolution,policy}'='archived_tag_proposal:v1'$a$;
 policy_list text:=$a$'country_import_marker:v1','retired_import_tag:v1','archived_tag_proposal:v1')$a$;
 lifecycle text:=$a$'archived_tag_proposal:v1','unmapped_import_tag:v1')$a$;
begin
 if strpos(definition,archived||'));')=0 or strpos(definition,policy_list)=0 or strpos(definition,lifecycle)=0
  or strpos(definition,$a$  else '{}'::jsonb end,reason=excluded.reason$a$)=0 then
  raise exception 'Import hint producer contract changed';
 end if;
 definition:=replace(definition,policy_list,replace(policy_list,')',',''unsupported_friendly_hint:v1'')'));
 definition:=replace(definition,lifecycle,replace(lifecycle,')',',''unsupported_friendly_hint:v1'')'));
 definition:=replace(definition,archived||'));',archived||$review$)
   OR (tag_suggestions.status='superseded' AND tag_suggestions.metadata#>>'{review_resolution,policy}'='unsupported_friendly_hint:v1'
    AND excluded.tag_id=tag_suggestions.tag_id AND nullif(btrim(excluded.metadata->>'source_url'),'') IS NOT NULL));$review$);
 definition:=replace(definition,$a$  else '{}'::jsonb end,reason=excluded.reason$a$,$review$
  when tag_suggestions.status='superseded' and tag_suggestions.metadata#>>'{review_resolution,policy}'='unsupported_friendly_hint:v1'
   then jsonb_build_object('review_lifecycle',jsonb_build_object('policy','unsupported_friendly_hint:v1',
    'reopened_at',clock_timestamp(),'human_reviewed',false))
  else '{}'::jsonb end,reason=excluded.reason$review$);
 execute definition;
end $producer$;

create or replace function api_private.tag_proposal_lifecycle_context(p_id uuid)
returns jsonb language sql stable set search_path='' as $fn$
 select jsonb_build_object('tag_target_lifecycle',s.metadata->'review_lifecycle') from public.tag_suggestions s
 where s.id=p_id and s.source='entity-tag-rules-v1' and s.status='pending'
  and s.metadata#>>'{review_lifecycle,policy}' in('archived_tag_proposal:v1','unmapped_import_tag:v1','unsupported_friendly_hint:v1')
  and s.metadata#>>'{review_lifecycle,human_reviewed}'='false'
$fn$;

insert into api_private.unmapped_import_tag_checks(suggestion_id)
 select s.id from public.tag_suggestions s
 join public.admin_review_cases c on c.case_key='tags:'||s.id and c.active
 join public.admin_review_automation_jobs j on j.case_id=c.id and j.fingerprint=c.fingerprint
 where s.source='entity-tag-rules-v1' and s.status='pending' and j.status='blocked'
  and ((j.review_block_reason='missing_source_url' and api_private.unsupported_friendly_hint(s.entity_type,s.suggested_tag_name,s.tag_id,s.metadata))
    or (j.review_block_reason='insufficient_confidence' and api_private.redundant_tour_import_hint(s.entity_type,s.suggested_tag_name,s.tag_id,s.metadata)))
 on conflict do nothing;
