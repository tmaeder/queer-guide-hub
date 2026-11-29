-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 99991795959677 with no repo file — the signature of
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
-- Queue acknowledgment and its receipt commit atomically. An HTTP response can
-- be replayed even after lease expiry or a newer generation has been claimed.
CREATE TABLE api_private.ingestion_finalization_receipts(
 lease_token uuid PRIMARY KEY,domain text NOT NULL,staging_ids uuid[] NOT NULL,
 request_hash bytea NOT NULL,result jsonb NOT NULL,finished_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ingestion_finalization_receipts_finished_idx ON api_private.ingestion_finalization_receipts(finished_at);
ALTER TABLE api_private.ingestion_finalization_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON api_private.ingestion_finalization_receipts FROM PUBLIC,anon,authenticated;
GRANT SELECT ON api_private.ingestion_finalization_receipts TO service_role;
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
CREATE OR REPLACE FUNCTION public.reconcile_ingestion_domain_queue(p_limit integer DEFAULT 500)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_count integer;v_limit integer:=greatest(1,least(coalesce(p_limit,500),1000));v_domains integer;
BEGIN
 DELETE FROM api_private.ingestion_finalization_receipts WHERE lease_token IN(
  SELECT lease_token FROM api_private.ingestion_finalization_receipts
  WHERE finished_at<now()-interval '7 days' ORDER BY finished_at LIMIT 1000);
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
END $function$;
;
