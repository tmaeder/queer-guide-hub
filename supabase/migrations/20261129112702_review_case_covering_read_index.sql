-- Keep the hot stage/count path in a small index over active cases.
SET LOCAL lock_timeout='3s';
CREATE INDEX admin_review_cases_active_read ON public.admin_review_cases(stage,created_at,id)
 INCLUDE(source_keys,fingerprint,review_queue_type,review_staging_id,review_member_count,review_risk,review_confidence,updated_at)
 WHERE active;
-- Source authorization can be estimated as only a handful of cases even when
-- staff can see thousands. Avoid thousands of random job probes in aggregates.
ALTER FUNCTION api_private.get_admin_review_work_summary() SET enable_nestloop=off;
ALTER FUNCTION api_private.get_admin_review_worklist(text[],text,text,text,integer,integer) SET enable_nestloop=off;
