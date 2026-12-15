-- Reviewed geography redirects are not category assignments. An imported label
-- matching the entity's existing location needs no new taxonomy proposal.
set local lock_timeout='5s';
create function api_private.redundant_location_tag(p_type text,p_id uuid,p_label text,p_lock boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare t public.unified_tags;e jsonb;target jsonb;entity_table text;target_table text;
begin
 entity_table:=case p_type when 'venue' then 'venues' when 'event' then 'events' when 'organization' then 'organizations' end;
 if entity_table is null or p_id is null or p_label is null then return null;end if;
 if p_lock then
  select * into t from public.unified_tags where slug=p_label for share skip locked;
 else select * into t from public.unified_tags where slug=p_label;end if;
 if not found or not coalesce(t.status='active' and t.merged_into_id is null
  and t.publication_role='entity_redirect' and t.publication_role_reviewed_at is not null
  and t.canonical_entity_reviewed_at is not null and not t.restoration_review_required
  and t.canonical_entity_type in('city','country') and t.canonical_entity_id is not null,false)
 then return null;end if;
 execute format('select %s from public.%I e where id=$1%s',
  case when p_lock then 'to_jsonb(e)' else 'jsonb_build_object(''city_id'',e.city_id,''country_id'',e.country_id,''duplicate_of_id'',e.duplicate_of_id)' end,entity_table,
  case when p_lock then ' for share skip locked' else '' end) into e using p_id;
 if e is null or e->>'duplicate_of_id' is not null
  or (e->>case t.canonical_entity_type when 'city' then 'city_id' else 'country_id' end) is distinct from t.canonical_entity_id::text
 then return null;end if;
 target_table:=case t.canonical_entity_type when 'city' then 'cities' else 'countries' end;
 execute format('select %s from public.%I e where id=$1%s',
  case when p_lock then 'to_jsonb(e)' else 'jsonb_build_object(''duplicate_of_id'',e.duplicate_of_id,''shell_status'',e.shell_status)' end,target_table,
  case when p_lock then ' for share skip locked' else '' end) into target using t.canonical_entity_id;
 if target is null or target->>'duplicate_of_id' is not null
  or coalesce(target->>'shell_status','real')<>'real' then return null;end if;
 return jsonb_build_object('policy','reviewed_location_redirect:v1','tag_id',t.id,
  'entity_type',p_type,'entity_id',p_id,'canonical_entity_type',t.canonical_entity_type,
  'canonical_entity_id',t.canonical_entity_id)||case when p_lock then
   jsonb_build_object('record_hash',md5(e::text),'tag_hash',md5(to_jsonb(t)::text),'target_hash',md5(target::text)) else '{}'::jsonb end;
end $fn$;
revoke all on function api_private.redundant_location_tag(text,uuid,text,boolean) from public,anon,authenticated;
grant execute on function api_private.redundant_location_tag(text,uuid,text,boolean) to service_role;

-- Preserve manual choices on replay. Reopen an automatically retired proposal
-- when its location no longer agrees, even if the source fingerprint is unchanged.
do $producer$
declare d text;body_anchor text:='BEGIN';
 filter_anchor text:=$old$WHERE tag_suggestions.status='pending' OR
   (tag_suggestions.status='rejected' AND tag_suggestions.metadata->>'fingerprint' IS NOT NULL
    AND tag_suggestions.metadata->>'fingerprint' IS DISTINCT FROM excluded.metadata->>'fingerprint')$old$;
begin
 d:=regexp_replace(pg_get_functiondef('api_private.queue_entity_tag(text,uuid,uuid,text,jsonb)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if (length(d)-length(replace(d,body_anchor,'')))/length(body_anchor)<>1
  or (length(d)-length(replace(d,filter_anchor,'')))/length(filter_anchor)<>1
 then raise exception 'Entity tag producer contract changed';end if;
 d:=replace(d,body_anchor,body_anchor||$new$
 IF p_tag_id IS NULL AND p_metadata->>'origin'='imported-tag'
  AND NOT(coalesce(p_metadata,'{}') ?| ARRAY['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker'])
  AND api_private.redundant_location_tag(p_type,p_id,p_label) IS NOT NULL THEN RETURN; END IF;
$new$);
 execute replace(d,filter_anchor,$new$WHERE tag_suggestions.source='entity-tag-rules-v1' AND tag_suggestions.reviewed_by IS NULL
  AND (tag_suggestions.reviewed_at IS NULL OR tag_suggestions.status='rejected')
  AND (tag_suggestions.reason='Source evidence requires review'
   OR tag_suggestions.metadata#>>'{review_resolution,policy}'='reviewed_location_redirect:v1')
  AND (NOT(coalesce(tag_suggestions.metadata,'{}') ? 'review_resolution')
   OR tag_suggestions.metadata#>>'{review_resolution,policy}'='reviewed_location_redirect:v1')
  AND NOT(coalesce(tag_suggestions.metadata,'{}') ?| ARRAY['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker'])
  AND (tag_suggestions.status='pending' OR (tag_suggestions.status='rejected' AND (
   (tag_suggestions.metadata->>'fingerprint' IS NOT NULL
    AND tag_suggestions.metadata->>'fingerprint' IS DISTINCT FROM excluded.metadata->>'fingerprint')
   OR tag_suggestions.metadata#>>'{review_resolution,policy}'='reviewed_location_redirect:v1')))$new$);
end $producer$;

create function api_private.reconcile_redundant_location_tags(p_batch integer default 50,p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare r record;proof jsonb;after_source jsonb;case_row record;after_case jsonb;n integer:=0;closed integer:=0;
begin
 perform public.assert_admin_or_internal();
 if auth.uid() is not null then raise exception 'Internal actor required';end if;
 if exists(select 1 from public.admin_automations where slug='review_automatic_resolution' and not enabled)
 then return jsonb_build_object('skipped','paused');end if;
 if not pg_try_advisory_xact_lock(hashtext('review_redundant_location_tags'))
 then return jsonb_build_object('skipped','already_running');end if;
 for r in select s.*,to_jsonb(s) old_source from public.tag_suggestions s
  join public.unified_tags t on t.slug=s.suggested_tag_name and t.status='active'
   and t.publication_role='entity_redirect' and t.canonical_entity_type in('city','country')
  where s.status='pending' and s.source='entity-tag-rules-v1' and s.tag_id is null
   and s.reviewed_by is null and s.reviewed_at is null and s.reason='Source evidence requires review'
   and s.metadata->>'origin'='imported-tag'
   and not(s.metadata ? 'review_resolution')
   and not(coalesce(s.metadata,'{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker'])
   and api_private.redundant_location_tag(s.entity_type,s.entity_id,s.suggested_tag_name) is not null
   and not exists(select 1 from public.review_queue q where q.entity_type in('tag_suggestion','tag_suggestions')
    and q.entity_id=s.id and q.status='pending' and (q.resolved_by is not null or coalesce(q.details,'{}') ?|
     array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker']))
  order by s.created_at,s.id limit greatest(0,least(coalesce(p_batch,0),100)) for update of s skip locked
 loop
  proof:=api_private.redundant_location_tag(r.entity_type,r.entity_id,r.suggested_tag_name,true);
  if proof is null or exists(select 1 from public.review_queue q where q.entity_type in('tag_suggestion','tag_suggestions')
   and q.entity_id=r.id and q.status='pending' and (q.resolved_by is not null or coalesce(q.details,'{}') ?|
    array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker']))
  then continue;end if;
  n:=n+1;
  if p_dry_run is distinct from false then continue;end if;
  update public.tag_suggestions s set status='rejected',reviewed_at=now(),
   reason='auto-resolution: reviewed geography redirect already represented by existing location fields',
   metadata=s.metadata||jsonb_build_object('review_resolution',proof||jsonb_build_object('at',now(),
    'human_reviewed',false,'scope','Redundant category proposal only; no location or taxonomy fact verified or changed'))
   where s.id=r.id returning to_jsonb(s) into after_source;
  if after_source-array['status','reviewed_at','reason','metadata'] is distinct from
    r.old_source-array['status','reviewed_at','reason','metadata']
   or (after_source->'metadata')-'review_resolution' is distinct from r.old_source->'metadata'
   or api_private.redundant_location_tag(r.entity_type,r.entity_id,r.suggested_tag_name,true) is distinct from proof
  then raise exception 'Location proposal cleanup changed existing facts %',r.id;end if;
  insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('tag_suggestion',r.id,'redundant_location_tag:v1',r.old_source,after_source);
  for case_row in select c.* from public.admin_review_cases c where c.active and c.family='record'
   and c.item->>'queue_type'='tags' and c.item->>'id'=r.id::text and jsonb_array_length(c.members)=1
   and c.members#>>'{0,queue_type}'='tags' and c.members#>>'{0,id}'=r.id::text
   for update of c skip locked
  loop
   if public.admin_review_item('tags',r.id) is not null then continue;end if;
   update public.admin_review_cases set active=false,updated_at=now() where id=case_row.id
    returning to_jsonb(admin_review_cases) into after_case;
   insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    values('review_case',case_row.id,'redundant_location_tag_case:v1',to_jsonb(case_row),after_case);
   closed:=closed+1;
  end loop;
 end loop;
 return jsonb_build_object('dry_run',p_dry_run is distinct from false,'redundant_proposals',n,'cases_closed',closed);
end $fn$;
revoke all on function api_private.reconcile_redundant_location_tags(integer,boolean) from public,anon,authenticated;
grant execute on function api_private.reconcile_redundant_location_tags(integer,boolean) to service_role;
do $hook$
declare d text;anchor text:=$a$jsonb_build_object('dry_run',p_dry_run,$a$;
begin
 d:=regexp_replace(pg_get_functiondef('api_private.run_review_automatic_resolution(integer,boolean)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if (length(d)-length(replace(d,anchor,'')))/length(anchor)<>1
 then raise exception 'Automatic review resolution return changed';end if;
 execute replace(d,anchor,'jsonb_build_object(''redundant_location_tags'',api_private.reconcile_redundant_location_tags(least(v_limit,50),p_dry_run)) || '||anchor);
end $hook$;
