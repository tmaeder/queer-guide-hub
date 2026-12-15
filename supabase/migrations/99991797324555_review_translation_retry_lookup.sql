-- 99991797324555_review_translation_retry_lookup
--
-- TODO: why this migration exists.

-- Bound each retry-history lookup instead of rereading the full audit heap.
set local lock_timeout='5s';
set local statement_timeout='45s';
create index admin_review_repairs_translation_retry_idx on public.admin_review_repairs(entity_id,created_at)
 where entity_type='ai_suggestion' and reason='translation_timeout_recovery';
