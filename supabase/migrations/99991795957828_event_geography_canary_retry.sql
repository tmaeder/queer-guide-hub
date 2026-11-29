-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 99991795957828 with no repo file — the signature of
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
-- Retry only the two whitelisted technical failures after the resolver fix.
-- Keep their original validation, deduplication and review verdicts unchanged.
DO $retry$
DECLARE v_ids uuid[];v_count integer;
BEGIN
 SELECT validation_ids INTO v_ids FROM api_private.ingestion_domain_controls WHERE domain='event' FOR UPDATE;
 IF coalesce(cardinality(v_ids),0)=0 THEN RETURN;END IF;
 IF cardinality(v_ids)<>2 THEN RAISE EXCEPTION 'Unexpected event canary scope';END IF;
 IF EXISTS(SELECT 1 FROM api_private.ingestion_domain_queue WHERE staging_id=ANY(v_ids) AND lease_expires_at>now()) THEN
  RAISE EXCEPTION 'Event upstream lease is still active';END IF;
 SELECT count(*) INTO v_count FROM public.ingestion_staging s WHERE s.id=ANY(v_ids)
  AND s.source_name='ticketmaster' AND s.disposition='rejected'
  AND s.ai_validation_status='approved' AND s.review_status='approved'
  AND s.error_message LIKE 'commit_fn: City conflicts with location coordinates:%'
  AND NOT api_private.ingestion_run_is_live(s.pipeline_run_id)
  AND NOT EXISTS(SELECT 1 FROM public.admin_review_decisions d WHERE d.queue_key='staging' AND d.item_id=s.id AND d.actor_kind='staff');
 IF v_count<>2 THEN RAISE EXCEPTION 'Canary no longer contains the two eligible geographic failures';END IF;
 INSERT INTO public.ingestion_events(staging_id,stage,old_status,new_status,actor,payload)
 SELECT id,'geography_retry',disposition,'pending','event-geography-fix',
  jsonb_build_object('previous_error',error_message,'reason','canonical_coordinate_aware_city_resolver')
 FROM public.ingestion_staging WHERE id=ANY(v_ids);
 UPDATE public.ingestion_staging SET disposition='pending',error_message=NULL,updated_at=now() WHERE id=ANY(v_ids);
 UPDATE api_private.ingestion_domain_queue SET stage_cursor=0,attempts=0,last_error=NULL,
  next_attempt_at=now(),lease_token=NULL,lease_expires_at=NULL WHERE staging_id=ANY(v_ids);
 UPDATE api_private.ingestion_domain_controls SET batch_size=2,max_batches_per_hour=6 WHERE domain='event';
 UPDATE public.admin_automations SET enabled=true,lifecycle_state='active',updated_at=now() WHERE slug='event_ingestion_queue';
END $retry$;
SELECT public.dispatch_ingestion_domain_queue();
;
