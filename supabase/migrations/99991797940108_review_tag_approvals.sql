-- Group decisions already lock the source rows and target, then recheck
-- the fingerprint. Apply reviewed additions without reclassifying unchanged copy.
begin;
set local search_path = '';

create function api_private.apply_review_tag_approvals(p_table text, p_entity uuid, p_ids uuid[])
returns boolean language plpgsql security invoker set search_path='' as $fn$
declare
 kind text := case p_table when 'events' then 'event' when 'venues' then 'venue'
                           when 'organizations' then 'organization' end;
 storage text := case when kind='venue' then 'venues' else kind end;
 actor uuid := auth.uid();
 prior_sync text := coalesce(current_setting('app.entity_tag_sync',true),'');
 tagging jsonb;
 slugs text[];
 tag_ids uuid[];
 saved text[];
 changed integer;
begin
 if actor is null or not coalesce(public.has_role_jwt('admin'::public.app_role),false) then
  raise exception 'Admin access required' using errcode='42501';
 end if;
 if kind is null or coalesce(cardinality(p_ids),0)=0 then return false; end if;
 execute format('select enrichment_status->''tagging_v1'' from public.%I where id=$1',p_table)
  into strict tagging using p_entity;
 -- First-time tagging still needs the normal backup and discovery pass.
 if not coalesce(tagging ? 'previous_tags',false) then return false; end if;

 select array_agg(id order by id),array_agg(slug order by slug) into tag_ids,slugs from (
  select t.id,t.slug from public.tag_suggestions s
  join public.unified_tags t on t.id=s.tag_id
  where s.id=any(p_ids) and s.entity_id=p_entity and s.entity_type in (kind,p_table)
    and s.status='pending' and t.status='active' and t.merged_into_id is null
    and t.entity_kind::text in ('concept','descriptor','audience','practice','aesthetic','venue_feature')
    and nullif(btrim(t.slug),'') is not null
  order by t.id for update of t
 ) locked;
 if coalesce(cardinality(tag_ids),0)<>cardinality(p_ids) then
  raise exception 'Tag suggestion changed. Refresh before approving.' using errcode='40001';
 end if;

 insert into public.unified_tag_assignments
  (tag_id,entity_id,entity_type,assignment_source,assignment_context,evidence,reviewed_at)
 select distinct on (s.tag_id) s.tag_id,p_entity,storage,'manual',s.metadata->>'context',s.metadata,now()
 from public.tag_suggestions s where s.id=any(p_ids) order by s.tag_id,s.id
 on conflict(tag_id,entity_id,entity_type) do update set assignment_source='manual',
  assignment_context=excluded.assignment_context,evidence=excluded.evidence,reviewed_at=excluded.reviewed_at;

 -- Maintain both mirrors here. Suppress only recursive tag discovery/sync.
 perform set_config('app.entity_tag_sync','on',true);
 if kind='venue' then
  insert into public.venue_tag_assignments(venue_id,tag_id)
   select distinct p_entity,id from unnest(tag_ids) id on conflict do nothing;
 end if;
 execute format($sql$
  update public.%I set tags=array(select distinct s from unnest(coalesce(tags,'{}')||$1) s order by s),
   enrichment_status=jsonb_set(enrichment_status,'{tagging_v1}',
     $2||jsonb_build_object('processed_at',now(),'manual_added',$1))
  where id=$3 returning tags$sql$,p_table)
  into strict saved using slugs,tagging,p_entity;
 perform set_config('app.entity_tag_sync',prior_sync,true);
 if not coalesce(slugs <@ saved,false) then raise exception 'Approved tags were not saved'; end if;

 with approved as (
  update public.tag_suggestions set status='approved',reviewed_by=actor,reviewed_at=now()
   where id=any(p_ids) and status='pending' returning id
 )
 insert into public.admin_review_decisions(queue_key,item_id,actor_id,decision)
  select 'tags',id,actor,'approve' from approved;
 get diagnostics changed=row_count;
 if changed<>cardinality(p_ids) then raise exception 'Tag approval incomplete'; end if;

 update public.unified_tags t set usage_count=u.n from (
  select tag_id,count(*) n from public.unified_tag_assignments where tag_id=any(tag_ids) group by tag_id
 ) u where t.id=u.tag_id and t.usage_count is distinct from u.n;
 return true;
end $fn$;
revoke all on function api_private.apply_review_tag_approvals(text,uuid,uuid[]) from public,anon,authenticated,service_role;

do $patch$
declare
 d text:=pg_get_functiondef('api_private.decide_admin_review_group(uuid,text,text[],text,jsonb,jsonb)'::regprocedure);
 anchor text:=$old$ for m in select x from jsonb_array_elements(details->'members') x order by x->>'queue_type',x->>'id' loop
  source_key:=m->>'queue_type';chosen:=(source_key||':'||(m->>'id'))=any(p_selected) and p_action='approve';$old$;
begin
 if position(anchor in d)=0 or position('declare details jsonb;' in d)=0 then
  raise exception 'Review group decision changed';
 end if;
 d:=replace(d,'declare details jsonb;','declare details jsonb; tags_applied boolean:=false;');
 execute replace(d,anchor,$new$ if spec->>'kind'='tags' and p_action='approve' and cardinality(p_selected)>0 then
  tags_applied:=api_private.apply_review_tag_approvals(spec->>'table',target_id,array(
   select (x->>'id')::uuid from jsonb_array_elements(details->'members') x
   where x->>'queue_type'='tags' and ('tags:'||(x->>'id'))=any(p_selected)
  ));
 end if;
$new$||anchor||$new$
  if tags_applied and chosen and source_key='tags' then continue; end if;$new$);
end $patch$;
commit;
