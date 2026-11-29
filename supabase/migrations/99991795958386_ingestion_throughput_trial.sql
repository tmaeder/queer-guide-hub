-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 99991795958386 with no repo file — the signature of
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
-- Preserve the two-worker global ceiling and one lease per domain.
CREATE OR REPLACE FUNCTION public.claim_ingestion_domain_queue()
 RETURNS TABLE(domain text, parent_slug text, target_table text, lease_token uuid, staging_ids uuid[], stage_cursor integer, stages jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_first record;v_control api_private.ingestion_domain_controls%rowtype;v_ids uuid[];v_token uuid:=gen_random_uuid();
BEGIN
 IF NOT pg_try_advisory_xact_lock(hashtext('ingestion_domain_claim')) THEN RETURN;END IF;
 IF NOT EXISTS(SELECT 1 FROM public.admin_automations WHERE slug='ingestion_queue_dispatch' AND enabled) THEN RETURN;END IF;
 IF (SELECT count(DISTINCT coalesce(q.lease_token,('00000000-0000-0000-0000-'||substr(md5(q.domain),1,12))::uuid)) FROM api_private.ingestion_domain_queue q WHERE q.lease_expires_at>now())>=2 THEN RETURN;END IF;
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
DO $trial$
DECLARE c record;
BEGIN
 FOR c IN SELECT * FROM api_private.ingestion_domain_controls WHERE domain IN('news','marketplace') LOOP
  IF NOT EXISTS(SELECT 1 FROM public.admin_automations WHERE slug=c.parent_slug AND enabled) OR c.validation_ids IS NOT NULL THEN
   RAISE EXCEPTION 'Domain is not expanded and enabled: %',c.domain;END IF;
  IF EXISTS(SELECT 1 FROM api_private.ingestion_domain_queue WHERE domain=c.domain AND last_error IS NOT NULL) THEN
   RAISE EXCEPTION 'Domain has queue errors: %',c.domain;END IF;
  IF EXISTS(SELECT 1 FROM public.admin_automation_runs WHERE automation_slug=c.parent_slug
   AND started_at>now()-interval '20 minutes' AND status<>'success') THEN
   RAISE EXCEPTION 'Recent domain failure: %',c.domain;END IF;
  IF (SELECT count(*) FROM public.admin_automation_runs WHERE automation_slug=c.parent_slug
   AND status='success' AND started_at>now()-interval '30 minutes')<5 THEN
   RAISE EXCEPTION 'Insufficient normal-load samples: %',c.domain;END IF;
  UPDATE api_private.ingestion_domain_controls SET batch_size=3 WHERE domain=c.domain;
 END LOOP;
END $trial$;
SELECT public.dispatch_ingestion_domain_queue();
;
