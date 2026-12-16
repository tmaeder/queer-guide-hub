-- An unmappable import label is not an actionable assignment proposal.
-- Keep its evidence, retire only the hint, and periodically check approved mappings.
set local lock_timeout='5s';
create table api_private.unmapped_import_tag_checks(
 suggestion_id uuid primary key references public.tag_suggestions(id) on delete cascade,
 next_check_at timestamptz not null default now()
);
create index on api_private.unmapped_import_tag_checks(next_check_at,suggestion_id);
alter table api_private.unmapped_import_tag_checks enable row level security;
revoke all on api_private.unmapped_import_tag_checks from public,anon,authenticated,service_role;
create index admin_review_active_tag_members on public.admin_review_cases
 using gin((jsonb_path_query_array(members,'$[*] ? (@.queue_type == "tags").id','{}'::jsonb,false)) jsonb_path_ops) where active;

create function api_private.enqueue_unmapped_import_tag() returns trigger
language plpgsql security definer set search_path='' as $fn$
begin
 if new.source='entity-tag-rules-v1' and new.tag_id is null and new.metadata->>'origin'='imported-tag'
  and (new.status='pending' or(new.status='superseded' and new.metadata#>>'{review_resolution,policy}'='unmapped_import_tag:v1'))
 then insert into api_private.unmapped_import_tag_checks(suggestion_id) values(new.id) on conflict do nothing;end if;
 return null;
end $fn$;
revoke all on function api_private.enqueue_unmapped_import_tag() from public,anon,authenticated,service_role;
create trigger enqueue_unmapped_import_tag after insert or update on public.tag_suggestions
 for each row execute function api_private.enqueue_unmapped_import_tag();

create function api_private.unmapped_import_tag_target(p_type text,p_id uuid,p_label text,p_lock boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare e jsonb;tbl text;t public.unified_tags;mapping uuid;
 flags text[]:=array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker'];
begin
 tbl:=case p_type when 'venue' then 'venues' when 'event' then 'events' when 'organization' then 'organizations' end;
 if tbl is null or p_label is null then return null;end if;
 if p_lock then
  execute format('select to_jsonb(e) from public.%I e where id=$1 for share skip locked',tbl) into e using p_id;
 else e:=api_private.jev_record(tbl,p_id,false);end if;
 if e is null or e->>'duplicate_of_id' is not null or not public.entity_tag_entity_visible(p_type,p_id)
  or(tbl='events' and not coalesce(e->>'is_public'='true' and e->>'review_status' in('approved','auto') and e->>'status'='active',false))
  or(tbl='venues' and not coalesce(e->>'seo_indexable'='true' and e->>'review_status'='approved' and e->>'closed_at' is null,false))
  or(tbl='organizations' and e->>'status' is distinct from 'active')
  or coalesce(e->'enrichment_status','{}') ?| flags or coalesce(e#>'{field_provenance,tags}','{}') ?| flags
  or lower(coalesce(e#>>'{field_provenance,tags,source}','')) in('human','manual','user','admin')
  or coalesce(e#>'{enrichment_status,tagging_v1,manual_added}','[]') ? p_label
  or coalesce(e#>'{enrichment_status,tagging_v1,manual_removed}','[]') ? p_label
 then return null;end if;
 mapping:=public.resolve_entity_tag(p_label);
 if mapping is not null then
  if p_lock then select * into t from public.unified_tags where id=mapping for share skip locked;
   perform 1 from public.entity_tag_rules where tag_id=mapping for share;
  else select * into t from public.unified_tags where id=mapping;end if;
  if t.id is null or t.status<>'active' or t.merged_into_id is not null or public.resolve_entity_tag(t.slug) is distinct from mapping
   or not exists(select 1 from public.entity_tag_rules where tag_id=mapping)
   or coalesce(e#>'{enrichment_status,tagging_v1,manual_added}','[]') ? t.slug
   or coalesce(e#>'{enrichment_status,tagging_v1,manual_removed}','[]') ? t.slug
   or exists(select 1 from public.tag_suggestions s where s.entity_id=p_id and s.entity_type in(p_type,tbl)
    and s.tag_id=mapping and s.status='rejected')
  then return null;end if;
 end if;
 return jsonb_build_object('policy','unmapped_import_tag:v1','entity_type',p_type,'entity_id',p_id,
  'canonical_tag_id',mapping,'canonical_hash',case when t.id is not null then md5(to_jsonb(t)::text) end,
  'record_hash',md5(e::text),
  'unified_graph_hash',(select md5(coalesce(jsonb_agg(to_jsonb(a) order by a.id),'[]')::text)
   from public.unified_tag_assignments a where a.entity_id=p_id and a.entity_type in(p_type,tbl)),
  'venue_graph_hash',(select md5(coalesce(jsonb_agg(to_jsonb(a) order by a.id),'[]')::text)
   from public.venue_tag_assignments a where a.venue_id=p_id));
end $fn$;
revoke all on function api_private.unmapped_import_tag_target(text,uuid,text,boolean) from public,anon,authenticated,service_role;

create function api_private.reconcile_unmapped_import_tags(p_batch integer default 50,p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare q record;s public.tag_suggestions;before_source jsonb;after_source jsonb;expected_source jsonb;proof jsonb;mapping uuid;
 c public.admin_review_cases;after_case jsonb;own_retirement boolean;locked_cases integer;
 examined integer:=0;retired integer:=0;reopened integer:=0;closed integer:=0;
 flags text[]:=array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker'];
begin
 perform public.assert_admin_or_internal();
 if auth.uid() is not null then raise exception 'Internal actor required';end if;
 if p_batch is null or p_batch not between 0 and 100 or p_dry_run is null then raise exception 'Invalid unmapped hint batch';end if;
 if exists(select 1 from public.admin_automations where slug in('review_automatic_resolution','review_unmapped_import_tags') and not enabled)
 then return jsonb_build_object('skipped','paused');end if;
 if not pg_try_advisory_xact_lock(hashtext('review_unmapped_import_tags')) then return jsonb_build_object('skipped','already_running');end if;
 for q in select * from api_private.unmapped_import_tag_checks where next_check_at<=now()
  order by next_check_at,suggestion_id limit p_batch
 loop
  examined:=examined+1;
  if p_dry_run then select * into s from public.tag_suggestions where id=q.suggestion_id;
  else
   select * into s from public.tag_suggestions where id=q.suggestion_id for update skip locked;
   update api_private.unmapped_import_tag_checks set next_check_at=now()+interval '15 minutes' where suggestion_id=q.suggestion_id;
  end if;
  if s.id is null then continue;end if;
  if not p_dry_run then
   perform 1 from public.admin_review_cases held where held.active and(held.case_key='tags:'||s.id
    or jsonb_path_query_array(held.members,'$[*] ? (@.queue_type == "tags").id') @> to_jsonb(array[s.id::text])) for update skip locked;
   get diagnostics locked_cases=row_count;
   if locked_cases<>(select count(*) from public.admin_review_cases held where held.active and(held.case_key='tags:'||s.id
    or jsonb_path_query_array(held.members,'$[*] ? (@.queue_type == "tags").id') @> to_jsonb(array[s.id::text]))) then continue;end if;
  end if;
  own_retirement:=s.status='superseded' and s.metadata#>>'{review_resolution,policy}'='unmapped_import_tag:v1'
   and s.metadata#>>'{review_resolution,human_reviewed}'='false' and s.reviewed_at is not null
   and s.reason='auto-resolution: no approved canonical mapping; existing tags preserved'
   and s.metadata#>>'{review_resolution,at}'=to_jsonb(s.reviewed_at)#>>'{}';
  if not p_dry_run and not coalesce(own_retirement,false) and(s.status<>'pending' or s.tag_id is not null) then
   delete from api_private.unmapped_import_tag_checks where suggestion_id=s.id;
  end if;
  if s.source is distinct from 'entity-tag-rules-v1' or s.tag_id is not null or s.reviewed_by is not null
   or jsonb_typeof(s.metadata) is distinct from 'object' or s.metadata->>'origin' is distinct from 'imported-tag'
   or s.metadata->>'raw_label' is distinct from s.suggested_tag_name or s.metadata ?| flags
   or not coalesce(own_retirement,false) and(s.status is distinct from 'pending' or s.reviewed_at is not null
    or s.reason is distinct from 'Source evidence requires review' or s.metadata ? 'review_resolution')
   or exists(select 1 from public.review_queue held where held.entity_type in('tag_suggestion','tag_suggestions')
    and held.entity_id=s.id and held.status='pending' and(held.resolved_by is not null or coalesce(held.details,'{}') ?| flags))
   or exists(select 1 from public.admin_review_automation_jobs j join public.admin_review_cases held on held.id=j.case_id
    where held.active and held.case_key='tags:'||s.id and j.status='running' and j.lease_expires_at>now())
   or exists(select 1 from public.admin_review_cases held where held.active
    and(held.case_key='tags:'||s.id or jsonb_path_query_array(held.members,'$[*] ? (@.queue_type == "tags").id') @> to_jsonb(array[s.id::text]))
    and(held.family<>'record' or held.item->>'id' is distinct from s.id::text
     or held.item->>'queue_type' is distinct from 'tags' or jsonb_typeof(held.members) is distinct from 'array'
     or case when jsonb_typeof(held.members)='array' then jsonb_array_length(held.members)<>1 else true end
     or held.members#>>'{0,queue_type}' is distinct from 'tags' or held.members#>>'{0,id}' is distinct from s.id::text
     or coalesce(held.item->'meta','{}') ?| flags or coalesce(held.item->'risk_flags','{}') ?| flags
     or held.item ?| flags or coalesce(held.members#>'{0,meta}','{}') ?| flags
     or coalesce(held.members#>'{0,risk_flags}','{}') ?| flags or coalesce(held.members->0,'{}') ?| flags))
  then continue;end if;
  proof:=api_private.unmapped_import_tag_target(s.entity_type,s.entity_id,s.suggested_tag_name,not p_dry_run);
  if proof is null then continue;end if;
  mapping:=(proof->>'canonical_tag_id')::uuid;
  if not coalesce(own_retirement,false) and mapping is null then retired:=retired+1;
  elsif own_retirement and mapping is not null and not exists(select 1 from public.unified_tag_assignments a
   where a.entity_id=s.entity_id and a.entity_type in(s.entity_type,s.entity_type||'s') and a.tag_id=mapping)
   and not exists(select 1 from public.venue_tag_assignments a where a.venue_id=s.entity_id and a.tag_id=mapping)
   and not exists(select 1 from public.tag_suggestions other where other.id<>s.id and other.entity_id=s.entity_id
    and other.entity_type in(s.entity_type,s.entity_type||'s') and other.tag_id=mapping and other.status in('pending','approved','auto_approved'))
  then reopened:=reopened+1;
  else continue;end if;
  if p_dry_run then continue;end if;
  before_source:=to_jsonb(s);
  if mapping is null then
   update public.tag_suggestions set status='superseded',reviewed_at=now(),
    reason='auto-resolution: no approved canonical mapping; existing tags preserved',
    metadata=metadata||jsonb_build_object('review_resolution',proof||jsonb_build_object('at',now(),'human_reviewed',false,
     'scope','Unmappable machine hint only; existing tags unchanged; reopen when approved mapping becomes available')) where id=s.id
    returning to_jsonb(tag_suggestions) into expected_source;
  else
   update public.tag_suggestions set status='pending',tag_id=mapping,reviewed_at=null,reason='Source evidence requires review',
    metadata=(metadata-'review_resolution')||jsonb_build_object('review_lifecycle',jsonb_build_object('policy','unmapped_import_tag:v1',
     'canonical_tag_id',mapping,'reopened_at',clock_timestamp(),'human_reviewed',false)) where id=s.id
    returning to_jsonb(tag_suggestions) into expected_source;
  end if;
  select to_jsonb(src) into after_source from public.tag_suggestions src where id=s.id;
  if after_source is distinct from expected_source
   or after_source->>'status' is distinct from (case when mapping is null then 'superseded' else 'pending' end)
   or after_source->>'tag_id' is distinct from mapping::text
   or after_source-array['status','tag_id','reviewed_at','reason','metadata'] is distinct from before_source-array['status','tag_id','reviewed_at','reason','metadata']
   or (after_source->'metadata')-array['review_resolution','review_lifecycle'] is distinct from (before_source->'metadata')-array['review_resolution','review_lifecycle']
   or api_private.unmapped_import_tag_target(s.entity_type,s.entity_id,s.suggested_tag_name,true) is distinct from proof
  then raise exception 'Unmapped hint cleanup changed protected facts %',s.id;end if;
  insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('tag_suggestion',s.id,'unmapped_import_tag:v1',before_source,after_source);
  if mapping is not null then delete from api_private.unmapped_import_tag_checks where suggestion_id=s.id;continue;end if;
  for c in select * from public.admin_review_cases where active and case_key='tags:'||s.id and family='record'
   and item->>'id'=s.id::text and item->>'queue_type'='tags'
   and case when jsonb_typeof(members)='array' then jsonb_array_length(members)=1 else false end
   and members#>>'{0,queue_type}'='tags' and members#>>'{0,id}'=s.id::text for update skip locked
  loop
   update public.admin_review_cases set active=false,updated_at=now() where id=c.id;
   select to_jsonb(current_case) into after_case from public.admin_review_cases current_case where id=c.id;
   if after_case->>'active' is distinct from 'false' or after_case-array['active','updated_at'] is distinct from to_jsonb(c)-array['active','updated_at']
   then raise exception 'Unmapped hint case closure changed protected facts %',c.id;end if;
   insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    values('review_case',c.id,'unmapped_import_tag_case:v1',to_jsonb(c),after_case);
   closed:=closed+1;
  end loop;
 end loop;
 -- Scheduled native worklist refresh observes pending sources and the lifecycle
 -- marker, reopening cases and invalidating old job fingerprints together.
 return jsonb_build_object('dry_run',p_dry_run,'items_examined',examined,'superseded_proposals',retired,'reopened_proposals',reopened,'cases_closed',closed);
end $fn$;
revoke all on function api_private.reconcile_unmapped_import_tags(integer,boolean) from public,anon,authenticated;
grant execute on function api_private.reconcile_unmapped_import_tags(integer,boolean) to service_role;

-- Producer refreshes must retain the newly resolved binding and fresh-job marker.
do $producer$
declare original text;clean text;anchor text:='tag_id=excluded.tag_id,metadata=';
 lifecycle text:=$old$tag_suggestions.metadata#>>'{review_lifecycle,policy}'='archived_tag_proposal:v1'$old$;
begin
 original:=pg_get_functiondef('api_private.queue_entity_tag(text,uuid,uuid,text,jsonb)'::regprocedure);
 clean:=regexp_replace(regexp_replace(original,'/\*.*?\*/','','gs'),'--[^\n]*','','g');
 if (length(clean)-length(replace(clean,anchor,'')))/length(anchor)<>1
  or(length(clean)-length(replace(clean,lifecycle,'')))/length(lifecycle)<>1
 then raise exception 'Unmapped import producer contract changed';end if;
 original:=replace(original,anchor,$new$tag_id=case when tag_suggestions.metadata#>>'{review_lifecycle,policy}'='unmapped_import_tag:v1'
  then coalesce(excluded.tag_id,tag_suggestions.tag_id) else excluded.tag_id end,metadata=$new$);
 execute replace(original,lifecycle,$new$tag_suggestions.metadata#>>'{review_lifecycle,policy}' in('archived_tag_proposal:v1','unmapped_import_tag:v1')$new$);
end $producer$;
create or replace function api_private.tag_proposal_lifecycle_context(p_id uuid)
returns jsonb language sql stable set search_path='' as $fn$
 select jsonb_build_object('tag_target_lifecycle',s.metadata->'review_lifecycle') from public.tag_suggestions s
 where s.id=p_id and s.source='entity-tag-rules-v1' and s.status='pending'
  and s.metadata#>>'{review_lifecycle,policy}' in('archived_tag_proposal:v1','unmapped_import_tag:v1')
  and s.metadata#>>'{review_lifecycle,human_reviewed}'='false'
$fn$;

insert into api_private.unmapped_import_tag_checks(suggestion_id)
 select id from public.tag_suggestions where source='entity-tag-rules-v1' and status='pending' and tag_id is null
  and metadata->>'origin'='imported-tag' on conflict do nothing;
insert into public.admin_automations(slug,name,description,managed_by,enabled,trigger,schedule,action,lifecycle_state)
values('review_unmapped_import_tags','Retire unmappable import hints',
 'Preserve record tags and evidence. Retire unheld unmappable import hints; reopen when an approved mapping becomes available.',
 'system',true,'{"type":"schedule"}','2-59/5 * * * *',
 jsonb_build_object('type','cron','jobname','review_unmapped_import_tags','fn','api_private.reconcile_unmapped_import_tags',
  'command','set statement_timeout=''45s''; select api_private.reconcile_unmapped_import_tags(50,false);'),'active')
on conflict(slug) do update set name=excluded.name,description=excluded.description,schedule=excluded.schedule,
 action=excluded.action,updated_at=now();
select cron.schedule('review_unmapped_import_tags',schedule,public.admin_automation_effective_command(slug,action->>'command'))
 from public.admin_automations where slug='review_unmapped_import_tags' and enabled and lifecycle_state='active';
