-- 99991796032112_automation_backlog_blockers
--
-- Resume repaired producers at real-data-tested sizes; bound venue review scans.

SET LOCAL lock_timeout='5s';

-- Bound examined issues before running source-sensitive detectors. The cursor
-- rotates through still-valid findings instead of starving later repairs.
CREATE OR REPLACE FUNCTION public.reconcile_event_venue_quality_reviews(p_batch integer DEFAULT 500,p_dry_run boolean DEFAULT true)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp'
AS $function$
DECLARE
 r record; v_resolved integer:=0; v_examined integer:=0;
 v_limit integer:=greatest(0,least(coalesce(p_batch,500),100));
 v_cursor jsonb; v_after timestamptz; v_after_id uuid;
 v_last timestamptz; v_last_id uuid;
BEGIN
 PERFORM public.assert_admin_or_internal();
 IF NOT pg_try_advisory_xact_lock(hashtext('event_venue_review_cleanup')) THEN RETURN jsonb_build_object('skipped',true); END IF;
 SELECT action->'venue_review_cursor' INTO v_cursor FROM public.admin_automations WHERE slug='event_venue_link';
 IF pg_input_is_valid(v_cursor->>'detected_at','timestamptz') AND pg_input_is_valid(v_cursor->>'issue_id','uuid') THEN
  v_after:=(v_cursor->>'detected_at')::timestamptz; v_after_id:=(v_cursor->>'issue_id')::uuid;
 END IF;
 IF v_after IS NOT NULL AND NOT EXISTS(
  SELECT 1 FROM public.event_quality_issues i WHERE i.status='open' AND i.issue_code='NAMED_VENUE_UNLINKED'
   AND (i.detected_at,i.id)>(v_after,v_after_id)
   AND i.reviewed_by IS NULL AND i.reviewed_at IS NULL AND i.resolved_at IS NULL AND i.resolution IS NULL
   AND NOT(coalesce(i.evidence,'{}') ?| ARRAY['manual_hold','manual_review_required','governance_resolution','requires_confirm','force_review','human_reviewed'])
   AND coalesce(i.evidence->>'hard_blocker','false')<>'true'
 ) THEN v_after:=NULL; v_after_id:=NULL; END IF;
 FOR r IN
  SELECT i.id,i.event_id,i.detected_at FROM public.event_quality_issues i
  WHERE i.status='open' AND i.issue_code='NAMED_VENUE_UNLINKED'
   AND (v_after IS NULL OR (i.detected_at,i.id)>(v_after,v_after_id))
   AND i.reviewed_by IS NULL AND i.reviewed_at IS NULL AND i.resolved_at IS NULL AND i.resolution IS NULL
   AND NOT(coalesce(i.evidence,'{}') ?| ARRAY['manual_hold','manual_review_required','governance_resolution','requires_confirm','force_review','human_reviewed'])
   AND coalesce(i.evidence->>'hard_blocker','false')<>'true'
  ORDER BY i.detected_at,i.id LIMIT v_limit FOR UPDATE OF i SKIP LOCKED
 LOOP
  v_examined:=v_examined+1; v_last:=r.detected_at; v_last_id:=r.id;
  IF NOT EXISTS(SELECT 1 FROM public.event_quality_findings(r.event_id) f WHERE f.issue_code='NAMED_VENUE_UNLINKED') THEN
   v_resolved:=v_resolved+1;
   IF NOT p_dry_run THEN
    UPDATE public.event_quality_issues SET status='resolved',resolved_at=now(),reviewed_at=now(),reviewed_by=NULL,
     resolution='auto-reconcile: current linkage detector no longer reports this issue; no human verification claimed' WHERE id=r.id;
    UPDATE public.event_quality_current c SET open_issue_codes=coalesce((SELECT array_agg(i.issue_code ORDER BY i.issue_code)
     FROM public.event_quality_issues i WHERE i.event_id=r.event_id AND i.status='open'),'{}'::text[]) WHERE c.event_id=r.event_id;
   END IF;
  END IF;
 END LOOP;
 IF NOT p_dry_run AND v_examined>0 THEN
  UPDATE public.admin_automations SET action=jsonb_set(coalesce(action,'{}'),'{venue_review_cursor}',
   jsonb_build_object('detected_at',v_last,'issue_id',v_last_id,'checked_at',clock_timestamp()),true)
  WHERE slug='event_venue_link';
 END IF;
 RETURN jsonb_build_object('dry_run',p_dry_run,'examined',v_examined,'resolved_venue_findings',v_resolved);
END; $function$;

CREATE OR REPLACE FUNCTION public.run_event_venue_link()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_automation_id uuid;
  v_run_id        bigint;
  v_enabled       boolean;
  v_started_at    timestamptz := now();
  v_result        jsonb; v_source_result jsonb; v_reference_result jsonb;
BEGIN
  SELECT id, enabled INTO v_automation_id, v_enabled
  FROM public.admin_automations WHERE slug = 'event_venue_link';

  INSERT INTO public.admin_automation_runs
    (automation_id, automation_slug, started_at, status, items_examined, items_changed)
  VALUES (v_automation_id, 'event_venue_link', v_started_at, 'success', 0, 0)
  RETURNING id INTO v_run_id;

  IF v_enabled IS DISTINCT FROM true THEN
    UPDATE public.admin_automation_runs
      SET finished_at=now(), summary=jsonb_build_object('skipped',true,'reason','paused') WHERE id=v_run_id;
    UPDATE public.admin_automations SET last_run_at=v_started_at, last_run_status='paused' WHERE id=v_automation_id;
    RETURN jsonb_build_object('skipped',true,'reason','paused');
  END IF;

  v_source_result := public.reconcile_agendaq_event_venues(100,false);
 v_reference_result := api_private.reconcile_source_referenced_event_venues(100,false);
  v_result := public.link_event_venues(500, true, false);
  v_result := v_result || jsonb_build_object('source_location_labels',
    api_private.reconcile_agendaq_location_labels(100,false));
  v_result := v_result || jsonb_build_object(
   'source_location_matches',v_source_result,
   'candidates',coalesce((v_result->>'candidates')::int,0)+coalesce((v_source_result->>'candidates')::int,0),
   'linked',coalesce((v_result->>'linked')::int,0)+coalesce((v_source_result->>'linked_events')::int,0));
  v_result := v_result || jsonb_build_object('source_venue_references',v_reference_result,
  'candidates',coalesce((v_result->>'candidates')::int,0)+coalesce((v_reference_result->>'candidates')::int,0),
  'linked',coalesce((v_result->>'linked')::int,0)+coalesce((v_reference_result->>'linked_events')::int,0));
 v_result := v_result || public.reconcile_event_venue_quality_reviews(25,false);

  UPDATE public.admin_automation_runs
    SET finished_at=now(),
        items_examined=coalesce((v_result->>'candidates')::int, 0)+coalesce((v_result->>'examined')::int,0),
        items_changed=coalesce((v_result->>'linked')::int, 0)+coalesce((v_result->>'resolved_venue_findings')::int,0),
        summary=v_result
    WHERE id=v_run_id;
  UPDATE public.admin_automations SET last_run_at=v_started_at, last_run_status='success' WHERE id=v_automation_id;
  RETURN v_result;
EXCEPTION WHEN OTHERS THEN
  UPDATE public.admin_automation_runs SET finished_at=now(), status='error', error=SQLERRM WHERE id=v_run_id;
  UPDATE public.admin_automations SET last_run_at=v_started_at, last_run_status='error' WHERE id=v_automation_id;
  RAISE;
END; $function$;

SELECT set_config('app.automation_state_reason','Recovered stale auto-pauses after successful bounded real-data canaries; venue SQL resume follows live validation',true);
UPDATE public.admin_automations a SET
 enabled=true,lifecycle_state='active',consecutive_failures=0,consecutive_partials=0,updated_at=now(),
 action=jsonb_set(a.action,'{command}',to_jsonb(replace(a.action->>'command',c.old_batch,c.new_batch)),true)
FROM(VALUES
 ('event_image_backfill','"batch_size":12','"batch_size":4'),
 ('event_image_quality','"batch_size":25','"batch_size":5'),
 ('marketplace_link_checker','"batch_size":75','"batch_size":10'),
 ('marketplace_description_enhance','"batch_size":50','"batch_size":3')
)c(slug,old_batch,new_batch)
WHERE a.slug=c.slug AND NOT a.enabled AND a.lifecycle_state='auto_paused'
 AND a.consecutive_failures>=3 AND a.action->>'type'='cron'
 AND position(c.old_batch IN a.action->>'command')>0;

