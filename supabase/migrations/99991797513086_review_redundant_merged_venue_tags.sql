-- Supersede a proposal on a merged venue only if its survivor already has the tag.
set local lock_timeout='5s';

create function api_private.redundant_merged_venue_tag(p_venue uuid,p_tag uuid,p_lock boolean)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare original public.venues; survivor public.venues; canonical public.unified_tags; assignment uuid; source_record jsonb;
 holds constant text[]:=array['manual_hold','manual_review_required','requires_confirm','force_review',
  'human_reviewed','governance_resolution','hard_blocker'];
begin
 if p_tag is null then return null; end if;
 if p_lock then
  select * into original from public.venues where id=p_venue for share skip locked;
  select * into survivor from public.venues where id=original.duplicate_of_id for share skip locked;
  select * into canonical from public.unified_tags where id=p_tag for share skip locked;
 else
  select * into original from public.venues where id=p_venue;
  select * into survivor from public.venues where id=original.duplicate_of_id;
  select * into canonical from public.unified_tags where id=p_tag;
 end if;
 source_record:=to_jsonb(original);
 if survivor.id is null or survivor.duplicate_of_id is not null
  or original.city_id is null or survivor.city_id is distinct from original.city_id
  or original.country_id is null or survivor.country_id is distinct from original.country_id
  or original.safety_gated is distinct from false or survivor.safety_gated is distinct from false
  or original.category is null or original.category='cruising'
  or survivor.category is null or survivor.category='cruising'
  or survivor.closed_at is not null or survivor.review_status is distinct from 'approved'
  or not coalesce(survivor.seo_indexable,false) or coalesce(survivor.closure_status,'open')<>'open'
  or canonical.id is null or canonical.status is distinct from 'active' or canonical.merged_into_id is not null
  or coalesce(original.enrichment_status,'{}') ?| holds
  or coalesce(source_record#>'{field_provenance,tags}','{}') ?| holds
  or lower(coalesce(source_record#>>'{field_provenance,tags,source}','')) in ('human','manual','user','admin')
  or coalesce(original.enrichment_status#>'{tagging_v1,manual_added}','[]') ? canonical.slug
  or coalesce(original.enrichment_status#>'{tagging_v1,manual_removed}','[]') ? canonical.slug
 then return null; end if;
 if p_lock then
  select id into assignment from public.venue_tag_assignments where venue_id=survivor.id and tag_id=p_tag
   order by id limit 1 for share skip locked;
  if assignment is null then
   select id into assignment from public.unified_tag_assignments
   where entity_id=survivor.id and entity_type in ('venue','venues') and tag_id=p_tag
   order by id limit 1 for share skip locked;
  end if;
 elsif not exists(select 1 from public.venue_tag_assignments where venue_id=survivor.id and tag_id=p_tag)
  and not exists(select 1 from public.unified_tag_assignments
   where entity_id=survivor.id and entity_type in ('venue','venues') and tag_id=p_tag)
 then return null; end if;
 if p_lock and assignment is null then return null; end if;
 return jsonb_build_object('policy','archived_tag_proposal:v1','surviving_venue_id',survivor.id,
  'tag_id',p_tag,'source_hash',md5(source_record::text),'survivor_hash',md5(to_jsonb(survivor)::text),
  'unified_graph_hash',(select md5(coalesce(jsonb_agg(to_jsonb(a) order by a.id),'[]')::text)
   from public.unified_tag_assignments a where a.entity_id in (original.id,survivor.id) and a.entity_type in ('venue','venues')),
  'venue_graph_hash',(select md5(coalesce(jsonb_agg(to_jsonb(a) order by a.id),'[]')::text)
   from public.venue_tag_assignments a where a.venue_id in (original.id,survivor.id)));
end $fn$;
revoke all on function api_private.redundant_merged_venue_tag(uuid,uuid,boolean) from public,anon,authenticated,service_role;

do $patch$
declare d text; edit record;
 eligible_case constant text:=$case$
 select c.id from public.admin_review_cases c
 join public.admin_review_automation_jobs j on j.case_id=c.id and j.fingerprint=c.fingerprint
 where c.active and c.family='record' and c.item->>'queue_type'='tags' and c.item->>'id'={suggestion}::text
  and c.item->>'risk' in ('routine','integrity')
  and c.members=jsonb_build_array(c.members->0) and c.members#>>'{0,id}'={suggestion}::text
  and c.members#>>'{0,queue_type}'='tags' and j.status='blocked'
  and j.review_block_reason in ('protected_review','missing_source','missing_source_url')
  and not (coalesce(c.item->'meta','{}') ?| holds or coalesce(c.item->'risk_flags','{}') ?| holds or c.item ?| holds
   or coalesce(c.members#>'{0,meta}','{}') ?| holds or coalesce(c.members#>'{0,risk_flags}','{}') ?| holds
   or coalesce(c.members->0,'{}') ?| holds)
  and not exists(select 1 from public.admin_review_cases other where other.active and other.id<>c.id
   and jsonb_path_query_array(other.members,'$[*].id') ? {suggestion}::text)
 $case$;
begin
 d:=regexp_replace(pg_get_functiondef('api_private.reconcile_archived_tag_proposals(integer,boolean)'::regprocedure),
  '--[^'||chr(10)||']*','','g');
 for edit in select * from (values
  ($a$n integer:=0;closed integer:=0;$a$,$b$n integer:=0;closed integer:=0;
   case_id uuid; holds constant text[]:=array['manual_hold','manual_review_required','requires_confirm','force_review',
    'human_reviewed','governance_resolution','hard_blocker'];$b$),
  ($a$and v.review_status='archived'$a$,$b$and (v.review_status='archived' or v.duplicate_of_id is not null)$b$),
  ($a$and api_private.archived_tag_target(s.entity_type,s.entity_id,s.suggested_tag_name) is not null$a$,
   $b$and (api_private.archived_tag_target(s.entity_type,s.entity_id,s.suggested_tag_name) is not null
    or (v.duplicate_of_id is not null and exists ($b$||replace(eligible_case,'{suggestion}','s.id')||$b$)
     and api_private.redundant_merged_venue_tag(s.entity_id,s.tag_id,false) is not null))$b$),
  ($a$proof:=api_private.archived_tag_target(r.entity_type,r.entity_id,r.suggested_tag_name,true);$a$,
   $b$proof:=coalesce(api_private.archived_tag_target(r.entity_type,r.entity_id,r.suggested_tag_name,true),
    api_private.redundant_merged_venue_tag(r.entity_id,r.tag_id,true));
   if proof ? 'surviving_venue_id' then$b$||
    replace(replace(eligible_case,'{suggestion}','r.id'),'select c.id from','select c.id into case_id from')||$b$
    for update of c,j skip locked;
    if case_id is null then continue; end if;
   end if;$b$),
  ($a$reason='auto-resolution: proposal target archived; historical tags preserved'$a$,
   $b$reason=case when proof ? 'surviving_venue_id' then 'auto-resolution: surviving venue already has this tag'
    else 'auto-resolution: proposal target archived; historical tags preserved' end$b$),
  ($a$or api_private.archived_tag_target(r.entity_type,r.entity_id,r.suggested_tag_name,true) is distinct from proof$a$,
   $b$or coalesce(api_private.archived_tag_target(r.entity_type,r.entity_id,r.suggested_tag_name,true),
    api_private.redundant_merged_venue_tag(r.entity_id,r.tag_id,true)) is distinct from proof$b$),
  ($a$values('tag_suggestion',r.id,'archived_tag_proposal:v1',r.old_source,after_source)$a$,
   $b$values('tag_suggestion',r.id,case when proof ? 'surviving_venue_id' then 'redundant_merged_venue_tag:v1'
    else 'archived_tag_proposal:v1' end,r.old_source,after_source)$b$),
  ($a$values('review_case',case_row.id,'archived_tag_proposal_case:v1',to_jsonb(case_row),after_case)$a$,
   $b$values('review_case',case_row.id,case when proof ? 'surviving_venue_id' then 'redundant_merged_venue_tag_case:v1'
    else 'archived_tag_proposal_case:v1' end,to_jsonb(case_row),after_case)$b$)
 ) as edits(old,new) loop
  if (length(d)-length(replace(d,edit.old,'')))/length(edit.old)<>1 then
   raise exception 'Tag proposal retirement contract changed near %',left(edit.old,70);
  end if;
  d:=replace(d,edit.old,edit.new);
 end loop;
 execute d;

 d:=regexp_replace(pg_get_functiondef('api_private.queue_entity_tag(text,uuid,uuid,text,jsonb)'::regprocedure),
  '--[^'||chr(10)||']*','','g');
 if strpos(d,'AND api_private.archived_tag_target(p_type,p_id,p_label) IS NOT NULL THEN RETURN;END IF;')=0 then
  raise exception 'Tag proposal producer retirement contract changed';
 end if;
 execute replace(d,'AND api_private.archived_tag_target(p_type,p_id,p_label) IS NOT NULL THEN RETURN;END IF;',
  'AND (api_private.archived_tag_target(p_type,p_id,p_label) IS NOT NULL OR (p_type=''venue'' AND
   api_private.redundant_merged_venue_tag(p_id,p_tag_id,false) IS NOT NULL)) THEN RETURN;END IF;');
end $patch$;
