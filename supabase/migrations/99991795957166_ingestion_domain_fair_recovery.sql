-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 99991795957166 with no repo file — the signature of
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
-- Recover actionable work fairly instead of spending the entire sweep on the
-- oldest source's held backlog. Review holds still re-enqueue on later changes.
CREATE OR REPLACE FUNCTION public.reconcile_ingestion_domain_queue(p_limit integer DEFAULT 500)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE v_count integer;v_limit integer:=greatest(1,least(coalesce(p_limit,500),1000));v_domains integer;
BEGIN
 SELECT count(*) INTO v_domains FROM api_private.ingestion_domain_controls c
 JOIN public.admin_automations a ON a.slug=c.parent_slug AND a.enabled WHERE c.validation_ids IS NULL;
 IF v_domains=0 THEN RETURN '{"enqueued":0}';END IF;
 INSERT INTO api_private.ingestion_domain_queue(staging_id,domain,enqueued_at)
 SELECT candidate.id,c.domain,candidate.created_at
 FROM api_private.ingestion_domain_controls c
 JOIN public.admin_automations a ON a.slug=c.parent_slug AND a.enabled
 CROSS JOIN LATERAL(
  SELECT s.id,s.created_at FROM public.ingestion_staging s
  WHERE s.target_table=c.target_table AND s.disposition IN('pending','approved')
   AND NOT api_private.ingestion_run_is_live(s.pipeline_run_id)
   AND api_private.ingestion_domain_row_ready(s)
   AND NOT EXISTS(SELECT 1 FROM api_private.ingestion_domain_queue q WHERE q.staging_id=s.id)
  ORDER BY s.created_at,s.id LIMIT greatest(1,v_limit/v_domains)
 ) candidate
 WHERE c.validation_ids IS NULL ORDER BY candidate.created_at,candidate.id
 LIMIT v_limit ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS v_count=ROW_COUNT;
 -- A prior unfiltered recovery may already have queued held records. Acknowledge
 -- only idle generations with no actionable stage; never clear errors or leases.
 UPDATE api_private.ingestion_domain_queue q SET processed_generation=q.generation
 FROM public.ingestion_staging s,api_private.ingestion_domain_controls c
 WHERE q.staging_id=s.id AND c.domain=q.domain AND c.validation_ids IS NULL
  AND q.generation>q.processed_generation AND q.stage_cursor=0
  AND q.lease_expires_at IS NULL AND q.last_error IS NULL
  AND NOT coalesce(api_private.ingestion_domain_row_ready(s),false);
 PERFORM public.dispatch_ingestion_domain_queue();
 RETURN jsonb_build_object('enqueued',v_count);
END $fn$;
REVOKE ALL ON FUNCTION public.reconcile_ingestion_domain_queue(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_ingestion_domain_queue(integer) TO service_role;
SELECT public.reconcile_ingestion_domain_queue(500);
;
