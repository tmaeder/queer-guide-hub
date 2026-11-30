-- Bind source cohorts before native checks. Bound lock waits defer safely; all publication and geography gates remain intact.
SET LOCAL lock_timeout='5s';

CREATE OR REPLACE FUNCTION public.commit_event_staging_batch(p_limit integer DEFAULT 50)
 RETURNS TABLE(staging_id uuid, event_id uuid, action text)
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_catalog'
 SET lock_timeout TO '1s'
AS $function$
DECLARE
  r RECORD;
  res RECORD;
  v_ids uuid[] := nullif(current_setting('app.ingestion_staging_ids',true),'')::uuid[];
  v_selector text;
  v_expected_rejection boolean;
BEGIN
  v_selector := $selector$
    SELECT id FROM public.ingestion_staging
    WHERE target_table = 'events'
       /* cohort */
      AND disposition IN ('pending','approved')
      AND ai_validation_status = 'approved'
      AND (dedup_status IN ('unique','duplicate','merge_candidate') OR dedup_status IS NULL)
      AND (review_status IN ('auto','approved') OR review_status IS NULL)
    ORDER BY created_at ASC
    LIMIT $2
    FOR UPDATE SKIP LOCKED
$selector$;
  v_selector := replace(v_selector,'/* cohort */',CASE WHEN v_ids IS NULL THEN '' ELSE 'AND id = ANY($1)' END);
  IF v_ids IS NOT NULL THEN
    BEGIN
      EXECUTE replace(v_selector,'FOR UPDATE SKIP LOCKED','FOR UPDATE NOWAIT') USING v_ids,p_limit;
    EXCEPTION WHEN lock_not_available THEN
      FOR r IN EXECUTE replace(v_selector,'FOR UPDATE SKIP LOCKED','') USING v_ids,p_limit LOOP
        staging_id:=r.id; event_id:=NULL; action:='deferred'; RETURN NEXT;
      END LOOP;
      RETURN;
    END;
  END IF;
  FOR r IN EXECUTE v_selector USING v_ids,p_limit
  LOOP
    BEGIN
      SELECT * INTO res FROM public.commit_event_staging_item(r.id, 'batch');
      staging_id := r.id; event_id := res.event_id; action := res.action;
      RETURN NEXT;
    EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
      staging_id:=r.id; event_id:=NULL; action:='deferred'; RETURN NEXT;
    WHEN OTHERS THEN
      v_expected_rejection := SQLSTATE='23514' AND SQLERRM LIKE 'event_city_resolution_refused:%';
      UPDATE public.ingestion_staging SET
        disposition = 'rejected',
        error_message = 'commit_fn: ' || SQLERRM,
        updated_at = now()
      WHERE id = r.id;
      INSERT INTO public.ingestion_events (staging_id, stage, new_status, actor, payload)
      VALUES (r.id, 'commit', 'rejected', 'batch',
              jsonb_build_object('error', SQLERRM, 'target_table', 'events','expected_rejection',v_expected_rejection));
      IF v_expected_rejection THEN
        staging_id:=r.id; event_id:=NULL; action:='rejected'; RETURN NEXT;
      END IF;
    END;
  END LOOP;
END;
$function$;

CREATE OR REPLACE FUNCTION public.news_commit_staging_batch(p_job_id uuid, p_pipeline_run_id uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 500)
 RETURNS TABLE(inserted integer, updated integer, skipped integer, errors integer, details jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
 SET lock_timeout TO '1s'
AS $function$
DECLARE v_gap_before jsonb; v_gap_after jsonb;
  v_inserted INT := 0; v_updated INT := 0; v_skipped INT := 0; v_errors INT := 0;
  v_row RECORD; v_norm JSONB; v_enr JSONB; v_meta JSONB; v_dates JSONB; v_urls JSONB; v_images JSONB;
  v_fp TEXT; v_existing_id UUID;
  v_published TIMESTAMPTZ; v_source_id UUID; v_title TEXT; v_url TEXT;
  v_content TEXT; v_image TEXT; v_image_attribution TEXT; v_image_hash TEXT; v_excerpt TEXT;
  v_lang TEXT;
  v_media_type TEXT; v_audio_url TEXT; v_duration INT;
  v_target_id UUID; v_action TEXT; v_details JSONB := '[]'::JSONB;
  v_quality_status TEXT; v_relevance NUMERIC; v_quality_after NUMERIC;
  v_quality_before NUMERIC; v_sentiment TEXT; v_blocked_reasons TEXT[];
  v_pipeline_ver TEXT;
  v_country_ids UUID[]; v_city_ids UUID[];
  v_review_items JSONB;
  v_ids uuid[] := nullif(current_setting('matching.news_commit_staging_ids',true),'')::uuid[];
  v_selector text;
BEGIN
  v_selector := $selector$
    SELECT id, normalized_data, enriched_data, raw_data, source_name
      FROM public.ingestion_staging
     WHERE job_id = $1 AND target_table = 'news_articles' AND disposition = 'pending'
       /* cohort */
       AND coalesce(dedup_status, 'pending') IN ('pending','unique','merge_candidate','duplicate')
       AND coalesce(ai_validation_status,'pending') IN ('pending','approved','needs_review')
       -- Review gate (2026-07-14): never commit rows a human hasn't cleared.
       -- pending_review waits for commit_news_staging_item (admin approval);
       -- rejected is terminal. 'auto'/'approved' may proceed.
       AND coalesce(review_status,'auto') NOT IN ('pending_review','rejected')
       -- LLM verdict gate: quality_status='rejected' (off-topic/low quality)
       -- must never go live; 'review' waits for the human queue.
       AND coalesce(enriched_data->>'quality_status','') NOT IN ('rejected','review')
       -- Verdict gate (2026-09-02). A row with NO verdict is not "not rejected",
       -- it is UNJUDGED, and the two were conflated here. news_articles
       -- .seo_indexable is NOT NULL DEFAULT true and this INSERT never names the
       -- column, so committing an unjudged row publishes it INDEXABLE with
       -- quality_status NULL — and run_news_safe_publish_sweep only ever promotes
       -- 'review', so nothing revisits it. Measured on prod 2026-09-02: 346 such
       -- articles live, still accruing (9 that day, 10 the day before, 74 on
       -- 08-28). The clause below it looks like it covers this and does not: it
       -- only holds an 'enriched' row, and only for 2 hours.
       --
       -- Bypassed when the quality pipeline is switched OFF, because then no row
       -- can ever earn a verdict and a strict gate would halt news commits
       -- entirely — the kill switch must stay a kill switch, not a wedge. That
       -- branch is why the 2-hour clause below is kept rather than deleted as
       -- redundant: with quality enabled this gate subsumes it, but with quality
       -- disabled it is the only thing still protecting a freshly-enriched row.
       AND (
         NOT (SELECT enabled FROM public.news_quality_settings WHERE id = 1)
         OR coalesce(enriched_data->>'quality_status','') <> ''
       )
       AND NOT (
         coalesce(enrichment_status,'') = 'enriched'
         AND coalesce(enriched_data->>'quality_status','') = ''
         AND created_at > now() - interval '2 hours'
       )
     ORDER BY created_at LIMIT $2
     /* cohort lock */
$selector$;
  v_selector := replace(v_selector,'/* cohort */',CASE WHEN v_ids IS NULL THEN '' ELSE 'AND id = ANY($3)' END);
  v_selector := replace(v_selector,'/* cohort lock */',CASE WHEN v_ids IS NULL THEN '' ELSE 'FOR UPDATE SKIP LOCKED' END);
  IF v_ids IS NOT NULL THEN
    BEGIN
      EXECUTE replace(v_selector,'FOR UPDATE SKIP LOCKED','FOR UPDATE NOWAIT') USING p_job_id,p_limit,v_ids;
    EXCEPTION WHEN lock_not_available THEN
      FOR v_row IN EXECUTE replace(v_selector,'FOR UPDATE SKIP LOCKED','') USING p_job_id,p_limit,v_ids LOOP
        v_skipped:=v_skipped+1;
        v_details:=v_details||jsonb_build_object('staging_id',v_row.id,'action','deferred','reason','staging_lock');
      END LOOP;
      RETURN QUERY SELECT v_inserted,v_updated,v_skipped,v_errors,v_details; RETURN;
    END;
  END IF;
  FOR v_row IN EXECUTE v_selector USING p_job_id,p_limit,v_ids
  LOOP
    BEGIN
      v_gap_before:=NULL; v_gap_after:=NULL; v_norm := coalesce(v_row.normalized_data, v_row.raw_data, '{}'::JSONB);
      v_enr  := coalesce(v_row.enriched_data, '{}'::JSONB);
      v_meta := coalesce(v_norm->'metadata', '{}'::JSONB);
      v_dates := coalesce(v_norm->'dates', '{}'::JSONB);
      v_urls := coalesce(v_norm->'urls', '[]'::JSONB);
      v_images := coalesce(v_norm->'images', '[]'::JSONB);
      v_title := nullif(trim(coalesce(v_norm->>'title', v_norm->>'name', '')), '');
      v_url := nullif(trim(coalesce(v_norm->>'url',
        CASE WHEN jsonb_array_length(v_urls) > 0 THEN v_urls->>0 ELSE NULL END,
        v_meta->>'url')), '');
      v_content := coalesce(v_norm->>'content', v_norm->>'description', '');
      v_image := coalesce(nullif(v_enr->>'image_url', ''), v_norm->>'image_url',
        CASE WHEN jsonb_array_length(v_images) > 0 THEN v_images->>0 ELSE NULL END,
        v_meta->>'image_url');
      v_image_attribution := nullif(v_enr->>'image_attribution', '');
      v_image_hash := nullif(v_enr->>'image_hash', '');
  IF coalesce((v_enr->>'image_suppressed')::boolean, false) THEN
    v_image := NULL; v_image_attribution := NULL; v_image_hash := NULL;
  END IF;
      v_excerpt := coalesce(v_norm->>'excerpt', v_meta->>'excerpt');
      v_lang := nullif(lower(split_part(coalesce(v_norm->>'lang', v_meta->>'lang', ''), '-', 1)), '');
      v_media_type := coalesce(nullif(v_meta->>'media_type',''), 'article');
      v_audio_url := nullif(v_meta->>'audio_url','');
      v_duration := nullif(v_meta->>'duration_seconds','')::INT;
      v_published := coalesce(
        nullif(v_norm->>'published_at','')::TIMESTAMPTZ,
        nullif(v_dates->>'start','')::TIMESTAMPTZ,
        nullif(v_meta->>'published_at','')::TIMESTAMPTZ, now());
      v_source_id := coalesce(nullif(v_norm->>'source_id','')::UUID, nullif(v_meta->>'source_id','')::UUID);
      v_quality_status := nullif(v_enr->>'quality_status', '');
      v_relevance := nullif(v_enr->>'relevance_score', '')::NUMERIC;
      v_quality_after := nullif(v_enr->>'quality_score_after', '')::NUMERIC;
      v_quality_before := nullif(v_enr->>'quality_score_before', '')::NUMERIC;
      v_sentiment := nullif(v_enr->>'sentiment', '');
      v_pipeline_ver := nullif(v_enr->>'quality_pipeline_version', '');
      v_blocked_reasons := CASE WHEN jsonb_typeof(v_enr->'auto_publish_blocked_reasons') = 'array'
        THEN ARRAY(SELECT jsonb_array_elements_text(v_enr->'auto_publish_blocked_reasons')) ELSE NULL END;
      v_country_ids := coalesce(
        CASE WHEN jsonb_typeof(v_enr->'country_ids') = 'array'
          THEN ARRAY(SELECT (jsonb_array_elements_text(v_enr->'country_ids'))::UUID) END,
        CASE WHEN jsonb_typeof(v_norm->'country_ids') = 'array'
          THEN ARRAY(SELECT (jsonb_array_elements_text(v_norm->'country_ids'))::UUID) END,
        '{}'::UUID[]);
      v_city_ids := coalesce(
        CASE WHEN jsonb_typeof(v_enr->'city_ids') = 'array'
          THEN ARRAY(SELECT (jsonb_array_elements_text(v_enr->'city_ids'))::UUID) END,
        CASE WHEN jsonb_typeof(v_norm->'city_ids') = 'array'
          THEN ARRAY(SELECT (jsonb_array_elements_text(v_norm->'city_ids'))::UUID) END,
        '{}'::UUID[]);
      v_review_items := v_enr->'quality_resolved_links'->'review';

      IF v_title IS NULL OR v_source_id IS NULL THEN
        UPDATE public.ingestion_staging SET disposition = 'rejected',
          error_message = 'missing title or source_id', processed_at = now() WHERE id = v_row.id;
        v_skipped := v_skipped + 1; CONTINUE;
      END IF;

      v_fp := public.news_compute_fingerprint(v_title, v_published, v_source_id, v_url);
      v_existing_id := NULL;
      IF v_fp IS NOT NULL THEN SELECT id INTO v_existing_id FROM public.news_articles WHERE fingerprint = v_fp LIMIT 1; END IF;
      IF v_existing_id IS NULL AND v_url IS NOT NULL THEN
        SELECT id INTO v_existing_id FROM public.news_articles WHERE url = v_url LIMIT 1; END IF;

      IF v_existing_id IS NULL THEN
        INSERT INTO public.news_articles (
          source_id, title, content, excerpt, url, image_url, image_attribution, image_hash, author,
          published_at, category, tags, country_ids, city_ids, content_language,
          media_type, audio_url, duration_seconds,
          fingerprint, content_hash, ingestion_run_id, ingestion_staging_id,
          slug, publisher_name, first_seen_at, last_seen_at, seen_count,
          quality_status, relevance_score, quality_score, quality_score_before,
          sentiment, quality_decision, quality_pipeline_version,
          last_quality_run_at, auto_publish_blocked_reasons
        ) VALUES (
          v_source_id, v_title, v_content,
          left(coalesce(v_excerpt, v_content), 500),
          coalesce(v_url, 'staging://' || v_row.id::TEXT), v_image, v_image_attribution, v_image_hash,
          coalesce(v_norm->>'author', v_meta->>'author'), v_published,
          coalesce(nullif(v_norm->>'category',''), 'general'),
          coalesce(ARRAY(SELECT jsonb_array_elements_text(v_norm->'tags')), '{}'::TEXT[]),
          v_country_ids, v_city_ids, v_lang,
          v_media_type, v_audio_url, v_duration,
          v_fp,
          encode(extensions.digest(convert_to(coalesce(v_content, v_title, ''), 'UTF8'), 'sha256'), 'hex'),
          p_pipeline_run_id, v_row.id,
          coalesce(
            case when (v_norm->>'slug') ~ '^([a-z0-9]|[a-z0-9][a-z0-9-]*[a-z0-9])$'
              then v_norm->>'slug' end,
            coalesce(nullif(trim(both '-' from substr(regexp_replace(lower(v_title), '[^a-z0-9]+', '-', 'g'), 1, 240)),''),'article')
              || '-' || substr(coalesce(v_fp, v_row.id::text), 1, 8)),
          -- Real outlet only: prefer an explicit publisher_name from the payload, else leave NULL
          -- so trg_set_publisher_name derives it. NEVER fall back to source_name ('rss-news').
          coalesce(nullif(v_norm->>'publisher_name',''), nullif(v_meta->>'publisher_name','')),
          now(), now(), 1,
          v_quality_status, v_relevance, v_quality_after, v_quality_before,
          v_sentiment, v_enr->'quality_decision', v_pipeline_ver,
          CASE WHEN v_quality_status IS NOT NULL THEN now() ELSE NULL END,
          v_blocked_reasons
        ) RETURNING id INTO v_target_id;
        v_inserted := v_inserted + 1; v_action := 'inserted';
      ELSE
        SELECT to_jsonb(t) INTO v_gap_before FROM public.news_articles t WHERE id=v_existing_id FOR UPDATE; UPDATE public.news_articles SET
          title = coalesce(v_title, title),
          content = coalesce(nullif(v_content,''), content),
          excerpt = public.merge_gap_value(excerpt,nullif(v_excerpt,'')),
          image_url = public.merge_gap_value(image_url,v_image),
          image_attribution = CASE WHEN public.merge_gap_empty(to_jsonb(image_url)) OR image_url=v_image THEN public.merge_gap_value(image_attribution,v_image_attribution) ELSE image_attribution END,
          image_hash = CASE WHEN public.merge_gap_empty(to_jsonb(image_url)) THEN v_image_hash ELSE image_hash END,
          author = coalesce(v_norm->>'author', v_meta->>'author', author),
          content_language = coalesce(v_lang, content_language),
          media_type = coalesce(v_media_type, media_type),
          audio_url = coalesce(v_audio_url, audio_url),
          duration_seconds = coalesce(v_duration, duration_seconds),
          published_at = LEAST(published_at, v_published),
          last_seen_at = now(), seen_count = coalesce(seen_count,1) + 1,
          fingerprint = coalesce(fingerprint, v_fp),
          content_hash = coalesce(content_hash, encode(extensions.digest(convert_to(coalesce(v_content, v_title, ''), 'UTF8'), 'sha256'), 'hex')),
          country_ids = ARRAY(SELECT DISTINCT unnest(coalesce(country_ids,'{}'::UUID[]) || v_country_ids)),
          city_ids    = ARRAY(SELECT DISTINCT unnest(coalesce(city_ids,'{}'::UUID[])    || v_city_ids)),
          quality_status = coalesce(v_quality_status, quality_status),
          relevance_score = coalesce(v_relevance, relevance_score),
          quality_score = coalesce(v_quality_after, quality_score),
          quality_score_before = coalesce(v_quality_before, quality_score_before),
          sentiment = coalesce(v_sentiment, sentiment),
          quality_decision = coalesce(v_enr->'quality_decision', quality_decision),
          quality_pipeline_version = coalesce(v_pipeline_ver, quality_pipeline_version),
          last_quality_run_at = CASE WHEN v_quality_status IS NOT NULL THEN now() ELSE last_quality_run_at END,
          auto_publish_blocked_reasons = coalesce(v_blocked_reasons, auto_publish_blocked_reasons),
          updated_at = now()
        WHERE id = v_existing_id RETURNING id INTO v_target_id;
        SELECT to_jsonb(t) INTO v_gap_after FROM public.news_articles t WHERE id=v_target_id; v_updated := v_updated + 1; v_action := 'updated';
      END IF;

      IF array_length(v_country_ids, 1) > 0 THEN
        INSERT INTO public.news_article_countries (article_id, country_id)
        SELECT v_target_id, cid FROM unnest(v_country_ids) AS cid
        ON CONFLICT (article_id, country_id) DO NOTHING;
      END IF;
      IF array_length(v_city_ids, 1) > 0 THEN
        INSERT INTO public.news_article_cities (article_id, city_id)
        SELECT v_target_id, cid FROM unnest(v_city_ids) AS cid
        ON CONFLICT (article_id, city_id) DO NOTHING;
      END IF;

      IF jsonb_typeof(v_review_items) = 'array' AND jsonb_array_length(v_review_items) > 0 THEN
        INSERT INTO public.entity_link_review
          (article_id, entity_type, candidate_name, score, context_snippet)
        SELECT v_target_id, COALESCE(item->>'type', 'country'),
               item->>'name', (item->>'score')::NUMERIC, item->>'reason'
          FROM jsonb_array_elements(v_review_items) AS item
         WHERE item->>'name' IS NOT NULL;
      END IF;

      UPDATE public.ingestion_staging
        SET disposition = v_action, target_record_id = v_target_id, processed_at = now() WHERE id = v_row.id;

      v_details := v_details || jsonb_build_object(
        'field_transfer',public.merge_gap_changes('news',v_gap_before,v_gap_after),'staging_id', v_row.id, 'article_id', v_target_id, 'action', v_action,
        'fingerprint', v_fp, 'quality_status', v_quality_status,
        'image_hash_set', v_image_hash IS NOT NULL,
        'countries_linked', array_length(v_country_ids, 1),
        'cities_linked', array_length(v_city_ids, 1),
        'entity_review_items', CASE WHEN jsonb_typeof(v_review_items) = 'array' THEN jsonb_array_length(v_review_items) ELSE 0 END);
    EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
      v_skipped:=v_skipped+1;
      v_details:=v_details||jsonb_build_object('staging_id',v_row.id,'action','deferred','reason','canonical_lock');
    WHEN OTHERS THEN
      v_errors := v_errors + 1;
      UPDATE public.ingestion_staging SET disposition = 'error', error_message = SQLERRM, processed_at = now() WHERE id = v_row.id;
    END;
  END LOOP;
  RETURN QUERY SELECT v_inserted, v_updated, v_skipped, v_errors, v_details;
END; $function$;

CREATE OR REPLACE FUNCTION public.run_ingestion_domain_sql_stage(p_lease_token uuid, p_stage text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_domain text;v_ids uuid[];v_fn text;v_result jsonb:='[]';v_job uuid;v_rec record;
 v_processed integer:=0;v_changed integer:=0;v_failed integer:=0;v_before integer;v_after integer;v_rows integer;v_lock_deferred integer:=0;v_rejected integer:=0;
BEGIN
 IF NOT public.ingestion_domain_lease_valid(p_lease_token) THEN RAISE EXCEPTION 'stale ingestion lease' USING ERRCODE='40001';END IF;
 SELECT q.domain,array_agg(q.staging_id) INTO v_domain,v_ids FROM api_private.ingestion_domain_queue q
 WHERE q.lease_token=p_lease_token AND q.lease_expires_at>now() GROUP BY q.domain;
 PERFORM 1 FROM api_private.ingestion_domain_queue WHERE lease_token=p_lease_token FOR UPDATE;
 IF v_domain IS NULL OR cardinality(v_ids)>10 THEN RAISE EXCEPTION 'invalid cohort';END IF;
 PERFORM set_config('app.ingestion_staging_ids',v_ids::text,true);
 PERFORM set_config('matching.news_commit_staging_ids',v_ids::text,true);
 -- Terminal cohorts need acknowledgement, with no native commit scan.
 IF p_stage IN ('commit','commit_backlog') AND NOT EXISTS(
  SELECT 1 FROM public.ingestion_staging WHERE id=ANY(v_ids) AND disposition IN ('pending','approved')
 ) THEN
  RETURN jsonb_build_object('items_examined',cardinality(v_ids),'items_processed',0,
   'items_succeeded',0,'items_failed',0,'results','[]'::jsonb,'skipped','terminal_cohort');
 END IF;
 SELECT count(*) INTO v_before FROM public.ingestion_events WHERE staging_id=ANY(v_ids) AND stage='commit' AND payload ? 'error' AND payload->>'expected_rejection' IS DISTINCT FROM 'true';
 IF p_stage='commit' THEN
  v_fn:=CASE v_domain WHEN 'venue' THEN 'commit_venue_staging_batch' WHEN 'event' THEN 'commit_event_staging_batch'
   WHEN 'personality' THEN 'commit_personality_staging_batch' WHEN 'news' THEN 'commit_news_staging_batch'
   WHEN 'marketplace' THEN 'commit_marketplace_staging_batch' END;
  EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(c)),''[]''::jsonb) FROM public.%I($1) c',v_fn) INTO v_result USING cardinality(v_ids);
  SELECT count(*),count(*) FILTER(WHERE r->>'action' IN('inserted','updated')),count(*) FILTER(WHERE r->>'action'='error' OR(r->>'action'='rejected' AND v_domain<>'event')),
   count(*) FILTER(WHERE r->>'action'='deferred'),count(*) FILTER(WHERE r->>'action'='rejected')
  INTO v_processed,v_changed,v_failed,v_lock_deferred,v_rejected FROM jsonb_array_elements(v_result) r;
 ELSIF p_stage='commit_backlog' AND v_domain='news' THEN
  FOR v_job IN SELECT DISTINCT job_id FROM public.ingestion_staging WHERE id=ANY(v_ids) AND job_id IS NOT NULL
   AND disposition='pending' AND coalesce(review_status,'auto') NOT IN('pending_review','rejected')
   AND coalesce(enriched_data->>'quality_status','') NOT IN('rejected','review','')
  LOOP
   SELECT * INTO v_rec FROM public.news_commit_staging_batch(v_job,null,cardinality(v_ids));
   v_processed:=v_processed+coalesce(v_rec.inserted,0)+coalesce(v_rec.updated,0)+coalesce(v_rec.skipped,0)+coalesce(v_rec.errors,0);
   v_changed:=v_changed+coalesce(v_rec.inserted,0)+coalesce(v_rec.updated,0);v_failed:=v_failed+coalesce(v_rec.errors,0);
   SELECT v_lock_deferred+count(*) INTO v_lock_deferred FROM jsonb_array_elements(coalesce(v_rec.details,'[]')) d WHERE d->>'action'='deferred';
   v_result:=v_result||coalesce(v_rec.details,'[]');
  END LOOP;
 ELSIF p_stage='propagate' AND v_domain='marketplace' THEN
  WITH latest AS MATERIALIZED(
   SELECT DISTINCT ON(s.target_record_id) s.target_record_id lid,s.classification_result c,s.disposition,s.review_status
   FROM public.ingestion_staging s JOIN public.marketplace_listings l ON l.id=s.target_record_id
   WHERE s.id=ANY(v_ids) AND s.entity_type='marketplace' AND s.classification_result IS NOT NULL AND l.lgbti_relevance_score IS NULL
    AND NOT EXISTS(SELECT 1 FROM public.ingestion_staging newer WHERE newer.target_record_id=s.target_record_id
     AND newer.entity_type='marketplace' AND newer.classification_result IS NOT NULL
     AND (newer.updated_at,newer.id)>(s.updated_at,s.id))
   ORDER BY s.target_record_id,s.updated_at DESC,s.id
  ),cand AS(SELECT * FROM latest WHERE disposition='committed' AND review_status='approved'
   AND c @> '{"lgbti_relevant":true}' AND c->>'routing_decision' IS DISTINCT FROM 'review'
   AND CASE WHEN jsonb_typeof(c->'lgbti_relevance_score')='number' THEN(c->>'lgbti_relevance_score')::numeric BETWEEN 0.7 AND 1 ELSE false END)
  UPDATE public.marketplace_listings l SET lgbti_relevance_score=(cand.c->>'lgbti_relevance_score')::numeric,
   sensitivity_flags=coalesce(cand.c->'sensitivity_flags','[]'),classified_at=now(),updated_at=now()
  FROM cand WHERE l.id=cand.lid AND l.lgbti_relevance_score IS NULL;
  GET DIAGNOSTICS v_changed=ROW_COUNT;v_processed:=v_changed;
 ELSE RAISE EXCEPTION 'unsupported SQL stage';END IF;
 SELECT count(*) INTO v_after FROM public.ingestion_events WHERE staging_id=ANY(v_ids) AND stage='commit' AND payload ? 'error' AND payload->>'expected_rejection' IS DISTINCT FROM 'true';
 v_failed:=greatest(v_failed,v_after-v_before);
 RETURN jsonb_build_object('items_examined',cardinality(v_ids),'items_processed',greatest(v_processed,v_changed+v_failed),
  'items_succeeded',v_changed,'items_failed',v_failed,'items_rejected',v_rejected,
  'worker_deferred',v_lock_deferred,'lock_deferred',v_lock_deferred,'results',v_result);
END $function$;

CREATE OR REPLACE FUNCTION public.finish_ingestion_domain_queue(p_lease_token uuid, p_next_stage integer, p_more boolean, p_error text, p_deferred boolean, p_summary jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_domain text;v_count integer;v_stages integer;v_request_hash bytea;v_receipt api_private.ingestion_finalization_receipts%rowtype;v_result jsonb;v_ids uuid[];
BEGIN
 v_request_hash:=sha256(convert_to(jsonb_build_object('next_stage',p_next_stage,'more',p_more,
  'error',p_error,'deferred',p_deferred,'summary',p_summary)::text,'UTF8'));
 -- Serialize duplicate acknowledgments without serializing unrelated domains.
 PERFORM pg_advisory_xact_lock(hashtextextended(p_lease_token::text,74219));
 SELECT * INTO v_receipt FROM api_private.ingestion_finalization_receipts WHERE lease_token=p_lease_token;
 IF FOUND THEN
  IF v_receipt.request_hash IS DISTINCT FROM v_request_hash THEN
   RAISE EXCEPTION 'finalization payload differs from completed lease' USING ERRCODE='22023';
  END IF;
  RETURN v_receipt.result||jsonb_build_object('replayed',true);
 END IF;
 SELECT q.domain,jsonb_array_length(c.stages) INTO v_domain,v_stages FROM api_private.ingestion_domain_queue q
 JOIN api_private.ingestion_domain_controls c ON c.domain=q.domain WHERE q.lease_token=p_lease_token AND q.lease_expires_at>now() LIMIT 1;
 IF v_domain IS NULL THEN RAISE EXCEPTION 'stale ingestion lease' USING ERRCODE='40001';END IF;
 IF p_next_stage<0 OR p_next_stage>=v_stages THEN RAISE EXCEPTION 'invalid stage cursor';END IF;
 SELECT array_agg(staging_id ORDER BY staging_id) INTO v_ids
 FROM api_private.ingestion_domain_queue WHERE lease_token=p_lease_token AND lease_expires_at>now();
 UPDATE api_private.ingestion_domain_queue q SET
  processed_generation=CASE WHEN s.disposition NOT IN('pending','approved') AND NOT(q.domain='marketplace' AND s.disposition='committed' AND p_more) THEN q.generation
   WHEN NOT p_more AND p_error IS NULL AND NOT coalesce(api_private.ingestion_domain_row_ready(s),false) THEN q.generation
   WHEN NOT p_more AND p_error IS NULL AND q.generation>q.claimed_generation THEN q.claimed_generation ELSE q.processed_generation END,
  stage_cursor=CASE WHEN s.disposition NOT IN('pending','approved') AND NOT(q.domain='marketplace' AND s.disposition='committed' AND p_more) THEN 0 ELSE p_next_stage END,
  attempts=CASE WHEN p_error IS NULL THEN 0 ELSE least(q.attempts+1,10) END,
  next_attempt_at=CASE WHEN p_error IS NOT NULL THEN greatest(q.lease_expires_at,now()+interval '10 minutes')
   WHEN p_deferred AND (coalesce((p_summary#>>'{commit,lock_deferred}')::integer,0)>0
     OR coalesce((p_summary#>>'{commit_backlog,lock_deferred}')::integer,0)>0) THEN now()+interval '30 seconds'
   WHEN p_deferred OR(NOT p_more AND q.generation=q.claimed_generation AND coalesce(api_private.ingestion_domain_row_ready(s),false)) THEN now()+interval '1 hour' ELSE now() END,
  lease_expires_at=CASE WHEN p_error IS NULL THEN null ELSE q.lease_expires_at END,
  lease_token=null,last_error=CASE WHEN p_error IS NOT NULL THEN left(p_error,2000)
   WHEN NOT p_more AND q.generation=q.claimed_generation AND coalesce(api_private.ingestion_domain_row_ready(s),false) THEN 'unchanged_ready_row' ELSE null END,last_summary=coalesce(p_summary,'{}')
 FROM public.ingestion_staging s WHERE s.id=q.staging_id AND q.lease_token=p_lease_token AND q.lease_expires_at>now();
 GET DIAGNOSTICS v_count=ROW_COUNT;
 IF v_count=0 THEN RAISE EXCEPTION 'stale ingestion lease' USING ERRCODE='40001';END IF;
 v_result:=jsonb_build_object('domain',v_domain,'finished',v_count,'deferred',p_deferred,
  'receipt_token',p_lease_token,'replayed',false);
 INSERT INTO api_private.ingestion_finalization_receipts(lease_token,domain,staging_ids,request_hash,result)
 VALUES(p_lease_token,v_domain,v_ids,v_request_hash,v_result);
 RETURN v_result;
END $function$;

CREATE OR REPLACE FUNCTION public.claim_ingestion_domain_queue()
 RETURNS TABLE(domain text, parent_slug text, target_table text, lease_token uuid, staging_ids uuid[], stage_cursor integer, stages jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_lock_timeout text:=current_setting('lock_timeout');v_first record;v_control api_private.ingestion_domain_controls%rowtype;v_ids uuid[];v_token uuid:=gen_random_uuid();v_worker_limit integer:=2;
BEGIN
 -- Brief contention must not discard a wake-up while another domain is due.
 BEGIN
  PERFORM set_config('lock_timeout','1s',true);
  PERFORM pg_advisory_xact_lock(hashtext('ingestion_domain_claim'));
 EXCEPTION WHEN lock_not_available THEN RETURN;
 END;
 PERFORM set_config('lock_timeout',v_lock_timeout,true);
 IF NOT EXISTS(SELECT 1 FROM public.admin_automations WHERE slug='ingestion_queue_dispatch' AND enabled) THEN RETURN;END IF;
 SELECT CASE WHEN action->>'max_active_workers' IN('1','2','3') THEN(action->>'max_active_workers')::integer ELSE 2 END
 INTO v_worker_limit FROM public.admin_automations WHERE slug='ingestion_queue_dispatch';
 IF (SELECT count(DISTINCT coalesce(q.lease_token,('00000000-0000-0000-0000-'||substr(md5(q.domain),1,12))::uuid)) FROM api_private.ingestion_domain_queue q WHERE q.lease_expires_at>now())>=v_worker_limit THEN RETURN;END IF;
 SELECT q.domain,q.stage_cursor INTO v_first FROM api_private.ingestion_domain_queue q
 JOIN api_private.ingestion_domain_controls c ON c.domain=q.domain
 JOIN public.admin_automations a ON a.slug=c.parent_slug AND a.enabled
 JOIN public.ingestion_staging s ON s.id=q.staging_id
 WHERE(q.generation>q.processed_generation OR q.stage_cursor>0) AND q.next_attempt_at<=now()
  AND(q.lease_expires_at IS NULL OR q.lease_expires_at<=now())
  AND(s.disposition IN('pending','approved') OR(q.domain='marketplace' AND s.disposition='committed'))
  AND (c.validation_ids IS NULL OR q.staging_id=ANY(c.validation_ids))
   AND NOT api_private.ingestion_run_is_live(s.pipeline_run_id)
  AND NOT EXISTS(SELECT 1 FROM api_private.ingestion_domain_queue busy WHERE busy.domain=q.domain AND busy.lease_expires_at>now())
  AND(c.hour_start<date_trunc('hour',now()) OR c.claimed_in_hour<c.max_batches_per_hour)
  AND NOT EXISTS(SELECT 1 FROM unnest(c.required_flags) f LEFT JOIN public.admin_automations flag ON flag.slug=f WHERE NOT coalesce(flag.enabled,false))
 ORDER BY c.last_claimed_at NULLS FIRST,q.enqueued_at,q.staging_id LIMIT 1 FOR UPDATE OF q SKIP LOCKED;
 IF NOT FOUND THEN RETURN;END IF;
 SELECT * INTO v_control FROM api_private.ingestion_domain_controls c WHERE c.domain=v_first.domain FOR UPDATE;
 SELECT array_agg(id ORDER BY created_at,id) INTO v_ids FROM(
  SELECT q.staging_id id,s.created_at FROM api_private.ingestion_domain_queue q JOIN public.ingestion_staging s ON s.id=q.staging_id
  WHERE q.domain=v_first.domain AND q.stage_cursor=v_first.stage_cursor
   AND(q.generation>q.processed_generation OR q.stage_cursor>0) AND q.next_attempt_at<=now()
   AND(q.lease_expires_at IS NULL OR q.lease_expires_at<=now())
   AND(s.disposition IN('pending','approved') OR(q.domain='marketplace' AND s.disposition='committed'))
   AND (v_control.validation_ids IS NULL OR q.staging_id=ANY(v_control.validation_ids))
   AND NOT api_private.ingestion_run_is_live(s.pipeline_run_id)
  ORDER BY q.enqueued_at,q.staging_id LIMIT v_control.batch_size FOR UPDATE OF q SKIP LOCKED
 ) claimed;
 IF coalesce(cardinality(v_ids),0)=0 THEN RETURN;END IF;
 -- Larger classified cohorts are cheap. Keep unmeasured model work at the
 -- validated two-record size, including mixed cohorts and checkpoint resumes.
 IF v_first.domain='marketplace' AND EXISTS(
  SELECT 1 FROM public.ingestion_staging s WHERE s.id=ANY(v_ids) AND s.classification_result IS NULL
 ) THEN v_ids:=v_ids[1:2];END IF;
 UPDATE api_private.ingestion_domain_queue q SET lease_token=v_token,lease_expires_at=now()+interval '10 minutes',claimed_generation=q.generation
 WHERE q.staging_id=ANY(v_ids);
 UPDATE api_private.ingestion_domain_controls c SET last_claimed_at=now(),
  claimed_in_hour=CASE WHEN c.hour_start<date_trunc('hour',now()) THEN 1 ELSE c.claimed_in_hour+1 END,hour_start=date_trunc('hour',now()) WHERE c.domain=v_first.domain;
 RETURN QUERY SELECT v_first.domain::text,v_control.parent_slug,v_control.target_table,v_token,v_ids,v_first.stage_cursor::integer,v_control.stages;
END $function$;

CREATE OR REPLACE FUNCTION public.dispatch_ingestion_domain_queue()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_request bigint;v_active integer;v_domains integer;v_i integer;v_requests jsonb:='[]'::jsonb;v_worker_limit integer:=2;v_wake_limit integer:=1;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.admin_automations WHERE slug='ingestion_queue_dispatch' AND enabled)
 THEN RETURN '{"skipped":"paused"}';END IF;
 IF NOT pg_try_advisory_xact_lock(hashtext('ingestion_domain_claim')) THEN RETURN '{"skipped":"busy"}';END IF;
 SELECT CASE WHEN action->>'max_active_workers' IN('1','2','3') THEN(action->>'max_active_workers')::integer ELSE 2 END,
  CASE WHEN action->>'max_wake_requests' IN('1','2','3') THEN(action->>'max_wake_requests')::integer ELSE 1 END
 INTO v_worker_limit,v_wake_limit FROM public.admin_automations WHERE slug='ingestion_queue_dispatch';
 SELECT count(DISTINCT coalesce(lease_token,('00000000-0000-0000-0000-'||substr(md5(domain),1,12))::uuid)) INTO v_active FROM api_private.ingestion_domain_queue WHERE lease_expires_at>now();
 IF v_active>=v_worker_limit
 THEN RETURN '{"skipped":"capacity"}';END IF;
 SELECT count(DISTINCT q.domain) FROM api_private.ingestion_domain_queue q
  JOIN api_private.ingestion_domain_controls c ON c.domain=q.domain
  JOIN public.admin_automations a ON a.slug=c.parent_slug AND a.enabled
  JOIN public.ingestion_staging s ON s.id=q.staging_id
  WHERE (q.generation>q.processed_generation OR q.stage_cursor>0) AND q.next_attempt_at<=now()
   AND (q.lease_expires_at IS NULL OR q.lease_expires_at<=now())
   AND (s.disposition IN('pending','approved') OR (q.domain='marketplace' AND s.disposition='committed'))
   AND (c.validation_ids IS NULL OR q.staging_id=ANY(c.validation_ids))
   AND NOT api_private.ingestion_run_is_live(s.pipeline_run_id)
   AND NOT EXISTS(SELECT 1 FROM api_private.ingestion_domain_queue busy WHERE busy.domain=q.domain AND busy.lease_expires_at>now())
   AND (c.hour_start<date_trunc('hour',now()) OR c.claimed_in_hour<c.max_batches_per_hour)
   AND NOT EXISTS(SELECT 1 FROM unnest(c.required_flags) f LEFT JOIN public.admin_automations flag ON flag.slug=f WHERE NOT coalesce(flag.enabled,false)) INTO v_domains;
 IF v_domains=0 THEN RETURN '{"skipped":"no_due_work"}';END IF;
 UPDATE api_private.ingestion_domain_dispatch_state SET last_dispatched_at=now()
 WHERE singleton AND (last_dispatched_at IS NULL OR last_dispatched_at<now()-interval '5 seconds');
 IF NOT FOUND THEN RETURN '{"skipped":"coalesced"}';END IF;
 FOR v_i IN 1..least(v_wake_limit,v_worker_limit-v_active,v_domains) LOOP
 SELECT net.http_post(url:='https://xqeacpakadqfxjxjcewc.supabase.co/functions/v1/ingestion-domain-worker',
  headers:=jsonb_build_object('Content-Type','application/json','x-internal-secret',
   (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='internal_invoke_secret')),
  body:='{}'::jsonb,timeout_milliseconds:=90000) INTO v_request;
 v_requests:=v_requests||to_jsonb(v_request);
 END LOOP;
 RETURN jsonb_build_object('request_id',v_requests->0,'request_ids',v_requests,'requests_dispatched',jsonb_array_length(v_requests));
END $function$;
