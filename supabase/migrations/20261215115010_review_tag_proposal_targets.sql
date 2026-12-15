-- Keep the target visible without changing the proposal or its application workflow.
create or replace view public.admin_review_src_tag_enrichment
with (security_invoker = true) as
select s.id,
  'tag-enrichment'::text as queue_type,
  s.entity_type as content_type,
  coalesce(t.name, s.proposed_value->>'name', s.suggestion_type) as title,
  s.suggestion_type as subtitle,
  'pending'::text as status,
  s.confidence::numeric as confidence_score,
  s.created_at,
  'tag-enrichment'::text as source,
  s.entity_id,
  s.entity_type as entity_table,
  false as has_diff,
  null::uuid as reporter_id,
  jsonb_build_object(
    'suggestion_type', s.suggestion_type,
    'locale', s.locale,
    'field', s.proposed_value->>'field',
    'current_value', s.current_value,
    'proposed_value', s.proposed_value,
    'review_notes', s.review_notes,
    'source_model', s.source_model,
    'workflow', 'tag-enrichment'
  ) as meta,
  null::text as flag_type,
  '{}'::jsonb as risk_flags
from public.ai_suggestions s
left join public.unified_tags t on s.entity_type = 'unified_tags' and t.id = s.entity_id
where (s.entity_type = 'unified_tags' or (s.suggestion_type = 'tag' and s.entity_id is null))
  and s.status in ('pending', 'approved')
  and s.applied_at is null
  and (s.status = 'approved' or s.expires_at is null or s.expires_at > now());

