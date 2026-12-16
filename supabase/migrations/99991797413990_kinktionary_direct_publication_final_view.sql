-- Kinktionary vocabulary reconciliation; source licence is non-commercial.
-- NOT ONE WORD OF THEIR PROSE IS COPIED OR ADAPTED.
create or replace view public.admin_review_src_sensitive_tags with(security_invoker=true) as  SELECT s.id,
    'sensitive-tags'::text AS queue_type,
    'unified_tags'::text AS content_type,
    s.name AS title,
    'Choose whether this tag may be indexed'::text AS subtitle,
    'pending'::text AS status,
    NULL::numeric AS confidence_score,
    s.created_at,
    'sensitive-tags'::text AS source,
    s.id AS entity_id,
    'unified_tags'::text AS entity_table,
    false AS has_diff,
    NULL::uuid AS reporter_id,
    jsonb_build_object('description', s.description, 'category', s.category, 'usage_count', s.usage_count, 'is_adult', s.is_adult, 'is_sensitive', s.is_sensitive, 'workflow', 'sensitive-tags', 'publication_role', s.publication_role, 'source_review_status', s.source_review_status) || COALESCE(holds.flags, '{}'::jsonb) AS meta,
    NULL::text AS flag_type,
    jsonb_build_object('requires_confirm', true) AS risk_flags
   FROM unified_tags s
     LEFT JOIN LATERAL ( SELECT api_private.review_tag_visibility_hold_flags(c.item, c.members) AS flags
           FROM admin_review_cases c
          WHERE c.active AND c.review_queue_type = 'sensitive-tags'::text AND c.case_key = ('sensitive-tags:'::text || s.id::text) AND api_private.review_tag_visibility_hold_flags(c.item, c.members) <> '{}'::jsonb
         LIMIT 1) holds ON true
  WHERE s.status = 'active'::text AND (s.is_sensitive OR s.is_adult) AND NOT COALESCE(s.human_reviewed, false) AND NOT COALESCE(((s.publication_role = 'utility'::text AND s.seo_indexable = false AND (s.source_review_status = ANY (ARRAY['complete'::text, 'general_reference'::text]))) OR (s.enrichment_status->'kinktionary_direct_publication'->>'copy_hash' = md5(coalesce(s.description,'')||E'\n'||coalesce(s.long_description,'')) AND s.enrichment_status->'kinktionary_direct_publication'->>'authorization' = 'direct_user_authorization' AND s.knowledge_published_at IS NOT NULL AND (s.enrichment_status->'kinktionary_research_20261216'->'final_evidence_check'->>'passed' = 'true' OR (s.enrichment_status->'kinktionary_20261215'->'final_edit'->>'passed'='true' AND s.enrichment_status->'kinktionary_20261215'->>'publication_authorization'='User explicitly requested all entries live, no drafts, 2026-12-15')))) AND s.restoration_review_required = false AND (s.enrichment_status IS NULL OR jsonb_typeof(s.enrichment_status) = 'object'::text) AND NOT COALESCE(s.enrichment_status, '{}'::jsonb) ?| ARRAY['manual_hold'::text, 'manual_review_required'::text, 'requires_confirm'::text, 'force_review'::text, 'human_reviewed'::text, 'hard_blocker'::text] AND COALESCE(holds.flags, '{}'::jsonb) = '{}'::jsonb AND NOT (EXISTS ( SELECT 1
           FROM review_queue q
          WHERE (q.entity_type = ANY (ARRAY['unified_tags'::text, 'tag'::text, 'tags'::text])) AND q.entity_id = s.id AND (q.resolved_by IS NOT NULL OR q.status = 'pending'::text AND (COALESCE(q.details, '{}'::jsonb) ?| ARRAY['manual_hold'::text, 'manual_review_required'::text, 'requires_confirm'::text, 'force_review'::text, 'human_reviewed'::text] OR (q.details ->> 'hard_blocker'::text) = 'true'::text)))), false);

