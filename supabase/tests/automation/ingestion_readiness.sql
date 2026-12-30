BEGIN;
DO $test$
DECLARE s public.ingestion_staging;
BEGIN
 s.id:=gen_random_uuid();s.target_table:='marketplace_listings';s.disposition:='pending';
 s.normalized_data:='{}';s.ai_validation_status:='approved';s.review_status:='approved';
 s.enrichment_status:='pending';s.dedup_status:='merge_candidate';
 s.classification_result:='{"lgbti_relevant":false}';
 IF api_private.ingestion_domain_row_ready(s) THEN RAISE EXCEPTION 'non-relevant merge candidate is not scoreable';END IF;
 s.classification_result:='{"lgbti_relevant":true}';
 IF NOT api_private.ingestion_domain_row_ready(s) THEN RAISE EXCEPTION 'relevant commit candidate was lost';END IF;
 s.classification_result:='{"lgbti_relevant":false}';s.dedup_status:='unique';
 IF NOT api_private.ingestion_domain_row_ready(s) THEN RAISE EXCEPTION 'unique quality candidate was lost';END IF;
 s.enriched_data:='{"quality_score":70}';
 IF api_private.ingestion_domain_row_ready(s) THEN RAISE EXCEPTION 'already scored irrelevant row loops';END IF;
 s.enrichment_status:='enriched';s.enriched_data:='{"quality_score":70,"quality_status":"passed"}';
 IF NOT api_private.ingestion_domain_row_ready(s) THEN RAISE EXCEPTION 'enriched quality completion was lost';END IF;
 s.review_status:='auto';s.dedup_status:='merge_candidate';
 IF NOT api_private.ingestion_domain_row_ready(s) THEN RAISE EXCEPTION 'review candidate was lost';END IF;
END $test$;
ROLLBACK;
