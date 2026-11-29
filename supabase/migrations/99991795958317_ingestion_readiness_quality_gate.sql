-- Match the deployed quality scorer's unique/pending dedup predicate.
CREATE OR REPLACE FUNCTION api_private.ingestion_domain_row_ready(s public.ingestion_staging)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 SELECT CASE WHEN s.disposition='committed' AND s.target_table='marketplace_listings' THEN
  s.classification_result @> '{"lgbti_relevant":true}' AND s.review_status='approved'
  AND EXISTS(SELECT 1 FROM public.marketplace_listings l WHERE l.id=s.target_record_id AND l.lgbti_relevance_score IS NULL)
 ELSE s.disposition IN('pending','approved') AND (
  (s.normalized_data IS NULL AND s.ai_validation_status<>'rejected')
  OR(s.ai_validation_status='pending' AND s.normalized_data IS NOT NULL)
  OR(s.ai_validation_status='approved' AND s.dedup_status='pending')
  OR(s.target_table IN('events','marketplace_listings') AND s.ai_validation_status IN('pending','approved')
   AND s.dedup_status IN('unique','pending')
   AND((s.enrichment_status='pending' AND s.enriched_data->>'quality_score' IS NULL)
    OR(s.enrichment_status='enriched' AND s.enriched_data->>'quality_status' IS NOT NULL)))
  OR(s.target_table='marketplace_listings' AND s.ai_validation_status='approved'
   AND s.classification_result IS NULL AND s.dedup_status IN('pending','unique','merge_candidate')
   AND NOT EXISTS(SELECT 1 FROM public.admin_review_decisions d WHERE d.queue_key='staging' AND d.item_id=s.id AND d.actor_kind='staff'))
  OR(s.ai_validation_status='approved' AND s.review_status='auto')
  OR(s.ai_validation_status='approved' AND coalesce(s.review_status,'auto') IN('auto','approved')
   AND coalesce(s.dedup_status,'unique') IN('unique','duplicate','merge_candidate')
   AND(s.target_table<>'marketplace_listings' OR s.classification_result @> '{"lgbti_relevant":true}')
   AND(s.target_table<>'news_articles' OR coalesce(s.enriched_data->>'quality_status','') NOT IN('','review','rejected')))
 ) END;
$function$;

-- Acknowledge only proven false-positive readiness errors, keeping their audit.
UPDATE api_private.ingestion_domain_queue q
SET processed_generation=q.generation,last_error=NULL,
 last_summary=q.last_summary||jsonb_build_object('previous_queue_error',q.last_error,'readiness_reconciled_at',now())
FROM public.ingestion_staging s
WHERE s.id=q.staging_id AND q.last_error='unchanged_ready_row' AND q.stage_cursor=0
 AND q.lease_expires_at IS NULL AND NOT coalesce(api_private.ingestion_domain_row_ready(s),false);
SELECT public.reconcile_ingestion_domain_queue(500);
