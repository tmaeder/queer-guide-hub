-- Supersession closes an obsolete proposal without rejecting a historical tag.
-- Native rejection deliberately removes assignments and must keep that meaning.
set local lock_timeout='5s';
do $status$
begin
 if (select pg_get_constraintdef(oid) from pg_constraint
  where conrelid='public.tag_suggestions'::regclass and conname='tag_suggestions_status_check')
  is distinct from $old$CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'auto_approved'::text])))$old$
 then raise exception 'Tag proposal status contract changed';end if;
 alter table public.tag_suggestions drop constraint tag_suggestions_status_check,
  add constraint tag_suggestions_status_check check(status in('pending','approved','rejected','auto_approved','superseded')) not valid;
 alter table public.tag_suggestions validate constraint tag_suggestions_status_check;
end $status$;

create function api_private.archived_tag_target(p_type text,p_id uuid,p_label text,p_lock boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare e jsonb;
begin
 if p_type is distinct from 'venue' or p_id is null or p_label is null then return null;end if;
 if p_lock then select to_jsonb(v) into e from public.venues v where id=p_id for share skip locked;
 else select to_jsonb(v) into e from public.venues v where id=p_id;end if;
 if e is null or e->>'review_status' is distinct from 'archived' or e->>'duplicate_of_id' is not null
  or e->>'safety_gated' is distinct from 'false' or e->>'category' is null or e->>'category'='cruising'
  or jsonb_typeof(e->'enrichment_status') is distinct from 'object'
  or coalesce(e->'enrichment_status','{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker']
  or coalesce(e#>'{field_provenance,tags}','{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker']
  or lower(coalesce(e#>>'{field_provenance,tags,source}','')) in('human','manual','user','admin')
  or coalesce(e#>'{enrichment_status,tagging_v1,manual_added}','[]') ? p_label
 then return null;end if;
 return jsonb_build_object('policy','archived_tag_proposal:v1','entity_type',p_type,'entity_id',p_id,
  'record_hash',md5(e::text),
  'unified_graph_hash',(select md5(coalesce(jsonb_agg(to_jsonb(a) order by a.id),'[]')::text)
   from public.unified_tag_assignments a where a.entity_id=p_id and a.entity_type in('venue','venues')),
  'venue_graph_hash',(select md5(coalesce(jsonb_agg(to_jsonb(a) order by a.id),'[]')::text)
   from public.venue_tag_assignments a where a.venue_id=p_id));
end $fn$;
revoke all on function api_private.archived_tag_target(text,uuid,text,boolean) from public,anon,authenticated;
grant execute on function api_private.archived_tag_target(text,uuid,text,boolean) to service_role;

create function api_private.reconcile_archived_tag_proposals(p_batch integer default 50,p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare r record;proof jsonb;after_source jsonb;case_row record;after_case jsonb;n integer:=0;closed integer:=0;
begin
 perform public.assert_admin_or_internal();
 if auth.uid() is not null then raise exception 'Internal actor required';end if;
 if p_batch is null or p_batch not between 0 and 100 or p_dry_run is null then raise exception 'Invalid archived proposal batch';end if;
 if exists(select 1 from public.admin_automations where slug='review_automatic_resolution' and not enabled)
 then return jsonb_build_object('skipped','paused');end if;
 if not pg_try_advisory_xact_lock(hashtext('review_archived_tag_proposals')) then return jsonb_build_object('skipped','already_running');end if;
 for r in select s.*,to_jsonb(s) old_source from public.tag_suggestions s
  join public.venues v on s.entity_type='venue' and v.id=s.entity_id and v.review_status='archived'
  where s.status='pending' and s.source='entity-tag-rules-v1' and s.reviewed_by is null and s.reviewed_at is null
   and s.reason='Source evidence requires review' and s.metadata->>'origin' in('imported-tag','catalogue-source-copy')
   and not(coalesce(s.metadata,'{}') ?| array['review_resolution','manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker'])
   and api_private.archived_tag_target(s.entity_type,s.entity_id,s.suggested_tag_name) is not null
   and not exists(select 1 from public.review_queue q where q.entity_type in('tag_suggestion','tag_suggestions') and q.entity_id=s.id and q.status='pending'
    and(q.resolved_by is not null or coalesce(q.details,'{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker']))
  order by s.created_at,s.id limit p_batch for update of s skip locked
 loop
  proof:=api_private.archived_tag_target(r.entity_type,r.entity_id,r.suggested_tag_name,true);
  if proof is null or exists(select 1 from public.review_queue q where q.entity_type in('tag_suggestion','tag_suggestions') and q.entity_id=r.id and q.status='pending'
   and(q.resolved_by is not null or coalesce(q.details,'{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker']))
  then continue;end if;
  n:=n+1;
  if p_dry_run then continue;end if;
  update public.tag_suggestions s set status='superseded',reviewed_at=now(),
   reason='auto-resolution: proposal target archived; historical tags preserved',
   metadata=s.metadata||jsonb_build_object('review_resolution',proof||jsonb_build_object('at',now(),
    'human_reviewed',false,'scope','Obsolete proposal only; historical record and assignments unchanged'))
  where s.id=r.id returning to_jsonb(s) into after_source;
  if after_source-array['status','reviewed_at','reason','metadata'] is distinct from r.old_source-array['status','reviewed_at','reason','metadata']
   or (after_source->'metadata')-'review_resolution' is distinct from r.old_source->'metadata'
   or api_private.archived_tag_target(r.entity_type,r.entity_id,r.suggested_tag_name,true) is distinct from proof
  then raise exception 'Archived proposal cleanup changed historical facts %',r.id;end if;
  insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('tag_suggestion',r.id,'archived_tag_proposal:v1',r.old_source,after_source);
  for case_row in select c.* from public.admin_review_cases c where c.active and c.family='record'
   and c.item->>'queue_type'='tags' and c.item->>'id'=r.id::text
   and case when jsonb_typeof(c.members)='array' then jsonb_array_length(c.members)=1 else false end
   and c.members#>>'{0,queue_type}'='tags' and c.members#>>'{0,id}'=r.id::text for update of c skip locked
  loop
   if public.admin_review_item('tags',r.id) is not null then continue;end if;
   update public.admin_review_cases set active=false,updated_at=now() where id=case_row.id returning to_jsonb(admin_review_cases) into after_case;
   insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    values('review_case',case_row.id,'archived_tag_proposal_case:v1',to_jsonb(case_row),after_case);
   closed:=closed+1;
  end loop;
 end loop;
 return jsonb_build_object('dry_run',p_dry_run,'superseded_proposals',n,'cases_closed',closed);
end $fn$;
revoke all on function api_private.reconcile_archived_tag_proposals(integer,boolean) from public,anon,authenticated;
grant execute on function api_private.reconcile_archived_tag_proposals(integer,boolean) to service_role;

do $producer$
declare original text;clean text;
 policies text:=$old$in('reviewed_location_redirect:v1','country_import_marker:v1','retired_import_tag:v1')$old$;
 reviewed text:=$old$(tag_suggestions.reviewed_at IS NULL OR tag_suggestions.status='rejected')$old$;
 metadata_write text:='metadata=excluded.metadata,reason=excluded.reason';
 last_clause text:=$old$OR tag_suggestions.metadata#>>'{review_resolution,policy}' $old$||policies||')))';
begin
 select pg_get_functiondef('api_private.queue_entity_tag(text,uuid,uuid,text,jsonb)'::regprocedure),
  regexp_replace(regexp_replace(pg_get_functiondef('api_private.queue_entity_tag(text,uuid,uuid,text,jsonb)'::regprocedure),
   '/\*.*?\*/','','gs'),'--[^\n]*','','g') into original,clean;
 if (length(clean)-length(replace(clean,'BEGIN','')))/length('BEGIN')<>1
  or (length(clean)-length(replace(clean,policies,'')))/length(policies)<>3
  or (length(clean)-length(replace(clean,reviewed,'')))/length(reviewed)<>1
  or (length(clean)-length(replace(clean,metadata_write,'')))/length(metadata_write)<>1
  or (length(clean)-length(replace(clean,last_clause,'')))/length(last_clause)<>1
 then raise exception 'Archived proposal producer contract changed';end if;
 original:=replace(original,'BEGIN',$new$BEGIN
 IF p_metadata->>'origin' IN ('imported-tag','catalogue-source-copy')
  AND NOT(coalesce(p_metadata,'{}') ?| ARRAY['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker'])
  AND api_private.archived_tag_target(p_type,p_id,p_label) IS NOT NULL THEN RETURN;END IF;$new$);
 original:=replace(original,last_clause,$new$OR tag_suggestions.metadata#>>'{review_resolution,policy}' $new$||policies||$new$))
   OR (tag_suggestions.status='superseded' AND tag_suggestions.metadata#>>'{review_resolution,policy}'='archived_tag_proposal:v1'))$new$);
 original:=replace(original,policies,$new$in('reviewed_location_redirect:v1','country_import_marker:v1','retired_import_tag:v1','archived_tag_proposal:v1')$new$);
 original:=replace(original,reviewed,$new$(tag_suggestions.reviewed_at IS NULL OR tag_suggestions.status in('rejected','superseded'))$new$);
 original:=replace(original,metadata_write,$new$metadata=(excluded.metadata-'review_lifecycle')||case
  when tag_suggestions.status='superseded' and tag_suggestions.metadata#>>'{review_resolution,policy}'='archived_tag_proposal:v1'
   then jsonb_build_object('review_lifecycle',jsonb_build_object('policy','archived_tag_proposal:v1','reopened_at',clock_timestamp(),'human_reviewed',false))
  when tag_suggestions.metadata#>>'{review_lifecycle,policy}'='archived_tag_proposal:v1'
   then jsonb_build_object('review_lifecycle',tag_suggestions.metadata->'review_lifecycle')
  else '{}'::jsonb end,reason=excluded.reason$new$);
 execute original;
end $producer$;

do $recurring$
declare original text;clean text;anchor text:=$old$jsonb_build_object('dry_run',p_dry_run,$old$;
begin
 select pg_get_functiondef('api_private.run_review_automatic_resolution(integer,boolean)'::regprocedure),
  regexp_replace(regexp_replace(pg_get_functiondef('api_private.run_review_automatic_resolution(integer,boolean)'::regprocedure),
   '/\*.*?\*/','','gs'),'--[^\n]*','','g') into original,clean;
 if (length(clean)-length(replace(clean,anchor,'')))/length(anchor)<>1
 then raise exception 'Archived proposal recurring cleanup contract changed';end if;
 execute replace(original,anchor,'jsonb_build_object(''archived_tag_proposals'',api_private.reconcile_archived_tag_proposals(least(v_limit,50),p_dry_run)) || '||anchor);
end $recurring$;

-- Reopened archive proposals need fresh jobs even when source text is unchanged.
create function api_private.tag_proposal_lifecycle_context(p_id uuid)
returns jsonb language sql stable set search_path='' as $fn$
 select jsonb_build_object('tag_target_lifecycle',s.metadata->'review_lifecycle') from public.tag_suggestions s
 where s.id=p_id and s.source='entity-tag-rules-v1' and s.status='pending'
  and s.metadata#>>'{review_lifecycle,policy}'='archived_tag_proposal:v1'
  and s.metadata#>>'{review_lifecycle,human_reviewed}'='false'
$fn$;
revoke all on function api_private.tag_proposal_lifecycle_context(uuid) from public,anon,authenticated;
grant execute on function api_private.tag_proposal_lifecycle_context(uuid) to service_role;
do $context$
declare original text;clean text;anchor text:='else null end context from classified raw';
begin
 select pg_get_functiondef('public.refresh_admin_review_worklist()'::regprocedure),
  regexp_replace(regexp_replace(pg_get_functiondef('public.refresh_admin_review_worklist()'::regprocedure),
   '/\*.*?\*/','','gs'),'--[^\n]*','','g') into original,clean;
 if (length(clean)-length(replace(clean,anchor,'')))/length(anchor)<>1
 then raise exception 'Archived proposal lifecycle fingerprint contract changed';end if;
 execute replace(original,anchor,$new$when raw.family='record' and item->>'queue_type'='tags'
  then api_private.tag_proposal_lifecycle_context((item->>'id')::uuid)
 else null end context from classified raw$new$);
end $context$;
