BEGIN;
DO $test$
DECLARE v_in uuid:=gen_random_uuid();v_out uuid:=gen_random_uuid();v_held uuid:=gen_random_uuid();
 v_rejected uuid:=gen_random_uuid();v_existing uuid:=gen_random_uuid();v_count integer;v_claim record;v_result jsonb;
BEGIN
 UPDATE public.admin_automations SET enabled=(slug='news_ingestion_queue')
 WHERE slug IN('news_ingestion_queue','marketplace_ingestion_queue','venue_ingestion_queue','event_ingestion_queue','personality_ingestion_queue');
 UPDATE api_private.ingestion_domain_controls SET validation_ids=ARRAY[v_rejected],max_batches_per_hour=30 WHERE domain='news';
 INSERT INTO public.ingestion_staging(id,target_table,entity_type,disposition,normalized_data,ai_validation_status,dedup_status,review_status)
 VALUES(v_in,'news_articles','news','pending','{"title":"Inside"}','approved','unique','approved'),
  (v_out,'news_articles','news','pending','{"title":"Outside"}','approved','unique','approved'),
  (v_held,'news_articles','news','pending','{"title":"Held"}','approved','unique','pending_review'),
  (v_rejected,'news_articles','news','pending','{"title":"Rejected"}','approved','unique','approved'),
  (v_existing,'news_articles','news','pending','{"title":"Existing","url":"https://example.com/published"}','approved','unique','approved');
 SELECT * INTO v_claim FROM public.claim_ingestion_domain_queue();
 IF v_claim.staging_ids IS DISTINCT FROM ARRAY[v_rejected] THEN RAISE EXCEPTION 'rejected cohort not claimed';END IF;
 UPDATE public.ingestion_staging SET disposition='rejected',review_status='rejected' WHERE id=v_rejected;
 v_result:=public.run_ingestion_domain_sql_stage(v_claim.lease_token,'commit');
 IF v_result->>'skipped'<>'terminal_cohort' OR v_result->>'items_processed'<>'0' THEN RAISE EXCEPTION 'terminal commit scanned: %',v_result;END IF;
 v_result:=public.run_ingestion_domain_sql_stage(v_claim.lease_token,'commit_backlog');
 IF v_result->>'skipped'<>'terminal_cohort' THEN RAISE EXCEPTION 'terminal backlog scanned';END IF;
 BEGIN
  PERFORM public.run_ingestion_domain_sql_stage(gen_random_uuid(),'commit');
  RAISE EXCEPTION 'stale lease accepted';
 EXCEPTION WHEN serialization_failure THEN NULL;END;
 INSERT INTO public.news_articles VALUES(v_existing,NULL,'https://example.com/published','passed',true);
 PERFORM set_config('app.ingestion_staging_ids',ARRAY[v_in,v_held,v_rejected,v_existing]::text,true);
 SELECT count(*) INTO v_count FROM public.commit_news_staging_batch(10);
 IF v_count<>1 OR NOT EXISTS(SELECT 1 FROM public.ingestion_staging WHERE id=v_in AND disposition='committed') THEN RAISE EXCEPTION 'eligible cohort not committed';END IF;
 IF EXISTS(SELECT 1 FROM public.ingestion_staging WHERE id=ANY(ARRAY[v_out,v_held,v_existing]) AND disposition<>'pending')
  OR NOT EXISTS(SELECT 1 FROM public.news_articles WHERE id=v_existing AND quality_status='passed' AND seo_indexable) THEN RAISE EXCEPTION 'scope/review/existing article gate bypassed';END IF;
 PERFORM set_config('app.ingestion_staging_ids','{}',true);
 SELECT count(*) INTO v_count FROM public.commit_news_staging_batch(10);
 IF v_count<>0 THEN RAISE EXCEPTION 'empty cohort became global';END IF;
 PERFORM set_config('app.ingestion_staging_ids','',true);
 SELECT count(*) INTO v_count FROM public.commit_news_staging_batch(1);
 IF v_count<>1 OR NOT EXISTS(SELECT 1 FROM public.ingestion_staging WHERE id=v_out AND disposition='committed') THEN RAISE EXCEPTION 'unscoped limit/gates changed';END IF;
END $test$;
ROLLBACK;
