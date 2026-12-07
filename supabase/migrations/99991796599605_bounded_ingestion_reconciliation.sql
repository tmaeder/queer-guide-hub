ALTER TABLE api_private.ingestion_domain_controls
 ADD COLUMN reconcile_after_created_at timestamptz,
 ADD COLUMN reconcile_after_id uuid,
 ADD COLUMN reconcile_cleanup_after_id uuid;

CREATE OR REPLACE FUNCTION public.reconcile_ingestion_domain_queue(p_limit integer DEFAULT 500)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_count integer:=0;v_added integer;v_limit integer:=greatest(1,least(coalesce(p_limit,500),1000));
 v_domains integer;v_share integer;c record;r record;v_ids uuid[];v_seen integer;v_last_created timestamptz;v_last_id uuid;
BEGIN
 IF NOT pg_try_advisory_xact_lock(hashtext('ingestion_queue_reconcile')) THEN RETURN '{"skipped":"already_running"}';END IF;
 DELETE FROM api_private.ingestion_finalization_receipts WHERE lease_token IN(
  SELECT lease_token FROM api_private.ingestion_finalization_receipts
  WHERE finished_at<now()-interval '7 days' ORDER BY finished_at LIMIT 1000);
 SELECT count(*) INTO v_domains FROM api_private.ingestion_domain_controls control
 JOIN public.admin_automations a ON a.slug=control.parent_slug AND a.enabled WHERE control.validation_ids IS NULL;
 IF v_domains=0 THEN RETURN '{"enqueued":0}';END IF;
 v_share:=greatest(1,v_limit/v_domains);
 FOR c IN SELECT controls.* FROM api_private.ingestion_domain_controls controls
 JOIN public.admin_automations a ON a.slug=controls.parent_slug AND a.enabled
 WHERE controls.validation_ids IS NULL ORDER BY controls.domain
 LOOP
  v_ids:='{}';v_seen:=0;
  -- Advance over held/live rows as well: a held prefix cannot starve ready work.
  FOR r IN SELECT s.id,s.created_at FROM public.ingestion_staging s
   WHERE s.target_table=c.target_table AND s.disposition IN('pending','approved')
    AND (c.reconcile_after_id IS NULL OR (s.created_at,s.id)>(c.reconcile_after_created_at,c.reconcile_after_id))
    AND NOT EXISTS(SELECT 1 FROM api_private.ingestion_domain_queue q WHERE q.staging_id=s.id)
   ORDER BY s.created_at,s.id LIMIT v_share
  LOOP
   v_ids:=array_append(v_ids,r.id);v_seen:=v_seen+1;v_last_created:=r.created_at;v_last_id:=r.id;
  END LOOP;
  INSERT INTO api_private.ingestion_domain_queue(staging_id,domain,enqueued_at)
  SELECT s.id,c.domain,s.created_at FROM public.ingestion_staging s
  WHERE s.id=ANY(v_ids) AND s.target_table=c.target_table AND s.disposition IN('pending','approved')
   AND NOT api_private.ingestion_run_is_live(s.pipeline_run_id)
   AND api_private.ingestion_domain_row_ready(s)
  LIMIT greatest(0,v_limit-v_count) ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_added=ROW_COUNT;v_count:=v_count+v_added;
  UPDATE api_private.ingestion_domain_controls SET
   reconcile_after_created_at=CASE WHEN v_seen=v_share THEN v_last_created END,
   reconcile_after_id=CASE WHEN v_seen=v_share THEN v_last_id END
   WHERE domain=c.domain;
  v_seen:=0;v_last_id:=NULL;
  FOR r IN SELECT q.staging_id FROM api_private.ingestion_domain_queue q
   WHERE q.domain=c.domain AND q.generation>q.processed_generation AND q.stage_cursor=0
    AND q.lease_expires_at IS NULL AND q.last_error IS NULL
    AND (c.reconcile_cleanup_after_id IS NULL OR q.staging_id>c.reconcile_cleanup_after_id)
   ORDER BY q.staging_id LIMIT v_share FOR UPDATE SKIP LOCKED
  LOOP
   v_seen:=v_seen+1;v_last_id:=r.staging_id;
   UPDATE api_private.ingestion_domain_queue q SET processed_generation=q.generation
   FROM public.ingestion_staging s
   WHERE q.staging_id=r.staging_id AND s.id=q.staging_id AND q.domain=c.domain
    AND q.generation>q.processed_generation AND q.stage_cursor=0
    AND q.lease_expires_at IS NULL AND q.last_error IS NULL
    AND NOT coalesce(api_private.ingestion_domain_row_ready(s),false);
  END LOOP;
  UPDATE api_private.ingestion_domain_controls SET reconcile_cleanup_after_id=CASE WHEN v_seen=v_share THEN v_last_id END
   WHERE domain=c.domain;
 END LOOP;
 PERFORM public.dispatch_ingestion_domain_queue();
 RETURN jsonb_build_object('enqueued',v_count);
END $function$;

DO $restore$
DECLARE job record;command_text text:='SET statement_timeout=''120s''; SELECT public.reconcile_ingestion_domain_queue(500);';
BEGIN
 SELECT * INTO job FROM public.admin_automations WHERE slug='ingestion_queue_reconcile' AND lifecycle_state='auto_paused';
 IF FOUND THEN
  UPDATE public.admin_automations SET action=coalesce(action,'{}')||jsonb_build_object('type','cron','jobname',coalesce(job.action->>'jobname',job.slug),'command',command_text),
   enabled=true,lifecycle_state='active',consecutive_failures=0,consecutive_partials=0,last_run_status=null WHERE id=job.id;
  PERFORM cron.schedule(coalesce(job.action->>'jobname',job.slug),job.schedule,public.admin_automation_effective_command(job.slug,command_text));
 END IF;
END $restore$;
