BEGIN;
DO $test$
DECLARE v_in uuid;v_out uuid;v_held uuid;v_domain text;v_table text;v_fn text;v_count integer;
BEGIN
 FOR v_domain,v_table,v_fn IN SELECT * FROM(VALUES('venue','venues','commit_venue_staging_batch'),('event','events','commit_event_staging_batch'),('personality','personalities','commit_personality_staging_batch'),('news','news_articles','commit_news_staging_batch')) t LOOP
  v_in:=gen_random_uuid();v_out:=gen_random_uuid();v_held:=gen_random_uuid();
  INSERT INTO public.ingestion_staging(id,target_table,entity_type,disposition,normalized_data,ai_validation_status,dedup_status,review_status)
  VALUES(v_in,v_table,v_domain,'pending','{"title":"Valid"}','approved','unique','approved'),
   (v_out,v_table,v_domain,'pending','{"title":"Outside"}','approved','unique','approved'),
   (v_held,v_table,v_domain,'pending','{"title":"Human held"}','approved','unique','pending_review');
  PERFORM set_config('app.ingestion_staging_ids',ARRAY[v_in,v_held]::text,true);
  EXECUTE format('SELECT count(*) FROM public.%I(10)',v_fn) INTO v_count;
  IF v_count<>1 THEN RAISE EXCEPTION '% native cohort count: %',v_domain,v_count;END IF;
  IF NOT EXISTS(SELECT 1 FROM public.ingestion_staging WHERE id=v_out AND disposition='pending')
   OR NOT EXISTS(SELECT 1 FROM public.ingestion_staging WHERE id=v_held AND disposition='pending' AND review_status='pending_review') THEN RAISE EXCEPTION '% scope or human gate bypassed',v_domain;END IF;
 END LOOP;
 -- Marketplace relevance remains mandatory even for an approved, scoped row.
 v_in:=gen_random_uuid();v_out:=gen_random_uuid();
 INSERT INTO public.ingestion_staging(id,target_table,entity_type,disposition,normalized_data,ai_validation_status,dedup_status,review_status,classification_result)
 VALUES(v_in,'marketplace_listings','marketplace','pending','{}','approved','unique','approved',null),
  (v_out,'marketplace_listings','marketplace','pending','{}','approved','unique','approved','{"lgbti_relevant":true}');
 PERFORM set_config('app.ingestion_staging_ids',ARRAY[v_in]::text,true);
 SELECT count(*) INTO v_count FROM public.commit_marketplace_staging_batch(10);
 IF v_count<>0 THEN RAISE EXCEPTION 'unclassified or outside marketplace row committed';END IF;
END $test$;
ROLLBACK;
