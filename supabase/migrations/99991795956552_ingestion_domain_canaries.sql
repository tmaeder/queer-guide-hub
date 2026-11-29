-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 99991795956552 with no repo file — the signature of
-- MCP `apply_migration`, which stamps a version and commits nothing. An applied
-- version with no file fails migration-versions on every PR in the repo and
-- makes `db push` refuse to run.
--
-- Reconstructed from `schema_migrations.statements`, which holds the PARSED
-- statements: trailing semicolons are stripped (re-added here) and any original
-- comment header is NOT recorded, so the reasoning that accompanied this
-- migration is lost. Verified by md5 against a server-computed digest.
--
-- Never re-run: `db push` matches on version and skips an applied one. The file
-- exists so history is complete and a rebuild from zero works.
-- Select genuine source records; no synthetic public entities or verdict resets.
DO $canary$
DECLARE c record;v_ids uuid[];v_where text;
BEGIN
 FOR c IN SELECT * FROM api_private.ingestion_domain_controls ORDER BY domain LOOP
  v_where:=CASE c.domain
   WHEN 'venue' THEN $p$s.target_table='venues' AND s.disposition='pending' AND s.ai_validation_status='pending' AND s.review_status='auto'$p$
   WHEN 'event' THEN $p$s.target_table='events' AND s.disposition='pending' AND s.source_name='ticketmaster' AND s.ai_validation_status='pending' AND s.review_status='auto'$p$
   WHEN 'news' THEN $p$s.target_table='news_articles' AND s.disposition='pending' AND s.source_name='rss-news' AND s.ai_validation_status='approved' AND s.review_status='auto' AND s.enriched_data->>'quality_status'='rejected'$p$
   WHEN 'marketplace' THEN $p$s.target_table='marketplace_listings' AND s.disposition='pending' AND s.source_name='provocateur' AND s.classification_result @> '{"lgbti_relevant":true}' AND s.review_status='approved' AND s.normalized_data#>>'{metadata,handle}' IN('princess-collar','mens-harness-titan-gold')$p$
   WHEN 'personality' THEN $p$s.target_table='personalities' AND s.disposition='pending' AND s.source_name='wikidata' AND s.raw_data->>'wikidata_qid'='Q7251'$p$ END;
  EXECUTE 'select array_agg(id) from(select s.id from public.ingestion_staging s where '||v_where||
   ' AND NOT api_private.ingestion_run_is_live(s.pipeline_run_id) ORDER BY s.created_at DESC,s.id LIMIT 2) candidate' INTO v_ids;
  IF coalesce(cardinality(v_ids),0)=0 THEN RAISE EXCEPTION 'No genuine canary for %',c.domain;END IF;
  UPDATE api_private.ingestion_domain_controls SET validation_ids=v_ids,batch_size=2,max_batches_per_hour=6 WHERE domain=c.domain;
  INSERT INTO api_private.ingestion_domain_queue AS q(staging_id,domain,enqueued_at)
  SELECT s.id,c.domain,s.created_at FROM public.ingestion_staging s WHERE s.id=ANY(v_ids)
  ON CONFLICT(staging_id) DO UPDATE SET generation=q.generation+1,next_attempt_at=now();
 END LOOP;
 -- All canary cohorts are explicitly bounded before any parent can claim them.
 UPDATE public.admin_automations SET enabled=true,lifecycle_state='active',updated_at=now()
 WHERE slug IN(SELECT parent_slug FROM api_private.ingestion_domain_controls);
END $canary$;
SELECT public.dispatch_ingestion_domain_queue();
;
