-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 99991795960272 with no repo file — the signature of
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
-- Install the tested dispatcher with a runtime limit of one. Raising the
-- limit later is a data update, so tuning does not reload the Data API schema.
UPDATE public.admin_automations SET action=action||'{"max_wake_requests":1}'::jsonb WHERE slug='ingestion_queue_dispatch';
CREATE OR REPLACE FUNCTION public.dispatch_ingestion_domain_queue()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_request bigint;v_active integer;v_domains integer;v_i integer;v_requests jsonb:='[]'::jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.admin_automations WHERE slug='ingestion_queue_dispatch' AND enabled)
 THEN RETURN '{"skipped":"paused"}';END IF;
 IF NOT pg_try_advisory_xact_lock(hashtext('ingestion_domain_claim')) THEN RETURN '{"skipped":"busy"}';END IF;
 SELECT count(DISTINCT coalesce(lease_token,('00000000-0000-0000-0000-'||substr(md5(domain),1,12))::uuid)) INTO v_active FROM api_private.ingestion_domain_queue WHERE lease_expires_at>now();
 IF v_active>=2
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
 FOR v_i IN 1..least(CASE WHEN (SELECT action->>'max_wake_requests' FROM public.admin_automations WHERE slug='ingestion_queue_dispatch')='2' THEN 2 ELSE 1 END,2-v_active,v_domains) LOOP
 SELECT net.http_post(url:='https://xqeacpakadqfxjxjcewc.supabase.co/functions/v1/ingestion-domain-worker',
  headers:=jsonb_build_object('Content-Type','application/json','x-internal-secret',
   (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='internal_invoke_secret')),
  body:='{}'::jsonb,timeout_milliseconds:=90000) INTO v_request;
 v_requests:=v_requests||to_jsonb(v_request);
 END LOOP;
 RETURN jsonb_build_object('request_id',v_requests->0,'request_ids',v_requests,'requests_dispatched',jsonb_array_length(v_requests));
END $function$;
SELECT public.dispatch_ingestion_domain_queue();
;
