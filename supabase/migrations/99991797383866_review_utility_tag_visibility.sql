-- Utility vocabulary cannot be indexed under enforce_tag_publication_role.
-- Retire only that ineligible visibility task, without reviewing or publishing
-- the tag. Source, restoration and explicit manual holds remain actionable.
set local lock_timeout='5s';
create or replace function api_private.review_tag_visibility_hold_flags(p_item jsonb,p_members jsonb)
returns jsonb language sql immutable parallel safe set search_path='' as $flags$
 select coalesce(jsonb_object_agg(f.key,f.value),'{}'::jsonb)
 from jsonb_each(
  case when jsonb_typeof(p_item->'meta')='object' then p_item->'meta' else '{}'::jsonb end ||
  case when jsonb_typeof(p_members->0->'meta')='object' then p_members->0->'meta' else '{}'::jsonb end ||
  case when jsonb_typeof(p_item->'risk_flags')='object' then (p_item->'risk_flags')-'requires_confirm' else '{}'::jsonb end ||
  case when jsonb_typeof(p_members->0->'risk_flags')='object' then (p_members->0->'risk_flags')-'requires_confirm' else '{}'::jsonb end
 ) f where f.key=any(array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','hard_blocker']);
$flags$;
revoke all on function api_private.review_tag_visibility_hold_flags(jsonb,jsonb) from public,anon,authenticated;
grant execute on function api_private.review_tag_visibility_hold_flags(jsonb,jsonb) to service_role;
-- Read only held cases; ordinary cached descriptions need not be decoded on
-- every count/detail request. case_key also bounds the lookup to one case.
create index admin_review_sensitive_tag_holds on public.admin_review_cases(case_key)
 where active and review_queue_type='sensitive-tags'
 and api_private.review_tag_visibility_hold_flags(item,members)<>'{}'::jsonb;
create or replace view public.admin_review_src_sensitive_tags with(security_invoker=true) as
 select s.id,'sensitive-tags'::text as queue_type,'unified_tags'::text as content_type,
 s.name as title,'Choose whether this tag may be indexed'::text as subtitle,
 'pending'::text as status,null::numeric as confidence_score,s.created_at,
 'sensitive-tags'::text as source,s.id as entity_id,'unified_tags'::text as entity_table,
 false as has_diff,null::uuid as reporter_id,
 jsonb_build_object('description',s.description,'category',s.category,'usage_count',s.usage_count,
  'is_adult',s.is_adult,'is_sensitive',s.is_sensitive,'workflow','sensitive-tags',
  'publication_role',s.publication_role,'source_review_status',s.source_review_status)||coalesce(holds.flags,'{}'::jsonb) as meta,
 null::text as flag_type,jsonb_build_object('requires_confirm',true) as risk_flags
 from public.unified_tags s
 left join lateral (
  select api_private.review_tag_visibility_hold_flags(c.item,c.members) flags
  from public.admin_review_cases c
  where c.active and c.review_queue_type='sensitive-tags' and c.case_key='sensitive-tags:'||s.id::text
   and api_private.review_tag_visibility_hold_flags(c.item,c.members)<>'{}'::jsonb
  -- case_key is unique; keep this bounded lookup from flattening into a full
  -- cached-description scan when the planner overestimates held cases.
  limit 1
 ) holds on true
 where s.status='active' and (s.is_sensitive or s.is_adult) and not coalesce(s.human_reviewed,false)
 and not coalesce(
  s.publication_role='utility' and s.seo_indexable=false
  and s.source_review_status in ('complete','general_reference') and s.restoration_review_required=false
  and (s.enrichment_status is null or jsonb_typeof(s.enrichment_status)='object')
  and not (coalesce(s.enrichment_status,'{}'::jsonb) ?|
   array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','hard_blocker'])
  and coalesce(holds.flags,'{}'::jsonb)='{}'::jsonb
  and not exists(select 1 from public.review_queue q where q.entity_type in ('unified_tags','tag','tags') and q.entity_id=s.id
   and (q.resolved_by is not null or (q.status='pending' and (
    coalesce(q.details,'{}'::jsonb) ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed']
    or q.details->>'hard_blocker'='true')))),
 false);
