-- No tag can be applied on this path. Existing visibility gates still govern reopening.
set lock_timeout='5s';
do $patch$
declare d text;gate text:=$gate$or not public.entity_tag_entity_visible(p_type,p_id)
  or(tbl='events' and not coalesce(e->>'is_public'='true' and e->>'review_status' in('approved','auto') and e->>'status'='active',false))
  or(tbl='venues' and not coalesce(e->>'seo_indexable'='true' and e->>'review_status'='approved' and e->>'closed_at' is null,false))
  or(tbl='organizations' and e->>'status' is distinct from 'active')$gate$;
  replacement text:=$new$or (not public.entity_tag_entity_visible(p_type,p_id)
  or(tbl='events' and not coalesce(e->>'is_public'='true' and e->>'review_status' in('approved','auto') and e->>'status'='active',false))
  or(tbl='venues' and not coalesce(e->>'seo_indexable'='true' and e->>'review_status'='approved' and e->>'closed_at' is null,false))
  or(tbl='organizations' and e->>'status' is distinct from 'active')) and not coalesce(
   not p_retire_mapped_hint and public.resolve_entity_tag(p_label) is null and e->>'safety_gated'='false'
   and e->>'review_status'='approved' and (
    tbl='events' and e->>'is_public'='true' and e->>'status'='completed'
     and case when pg_input_is_valid(coalesce(e->>'end_date',e->>'start_date'),'timestamptz')
      then coalesce(e->>'end_date',e->>'start_date')::timestamptz<now() else false end
    or tbl='venues' and e->>'seo_indexable'='false' and e->>'seo_deindex_reason'='thin'
     and e->>'closed_at' is null and e->>'closure_status'='open')
   and not exists(select 1 from public.tag_suggestions protected_tag
    join public.admin_review_cases protected_case on protected_case.active and protected_case.case_key='tags:'||protected_tag.id
    where protected_tag.entity_type=p_type and protected_tag.entity_id=p_id and protected_tag.suggested_tag_name=p_label
     and coalesce(protected_case.item->>'risk','') not in('routine','integrity')),false)$new$;
begin
 d:=regexp_replace(pg_get_functiondef('api_private.unmapped_import_tag_target(text,uuid,text,boolean,boolean)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if (length(d)-length(replace(d,gate,'')))/length(gate)<>1 then raise exception 'Unmapped tag eligibility changed';end if;
 execute replace(d,gate,replacement);
end $patch$;

insert into api_private.unmapped_import_tag_checks as checks(suggestion_id,next_check_at)
select s.id,coalesce(j.updated_at,now()) from public.admin_review_automation_jobs j
join public.admin_review_cases c on c.id=j.case_id and c.active and c.fingerprint=j.fingerprint
join public.tag_suggestions s on s.id=case when pg_input_is_valid(c.item->>'id','uuid') then (c.item->>'id')::uuid end
where j.status='blocked' and j.review_block_reason='protected_review' and c.family='record'
 and c.case_key='tags:'||s.id and c.item->>'queue_type'='tags' and c.item->>'risk' in('routine','integrity')
 and s.tag_id is null and s.status='pending' and s.source='entity-tag-rules-v1' and s.reason='Source evidence requires review'
 and s.reviewed_by is null and s.reviewed_at is null and s.metadata->>'origin'='imported-tag'
 and api_private.unmapped_import_tag_target(s.entity_type,s.entity_id,s.suggested_tag_name,false,false)->'canonical_tag_id'='null'::jsonb
on conflict(suggestion_id) do update set next_check_at=excluded.next_check_at
where checks.next_check_at>excluded.next_check_at;
reset lock_timeout;
