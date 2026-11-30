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

CREATE OR REPLACE FUNCTION public.reconcile_event_venue_link_reviews()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp'
AS $function$
DECLARE
 v_event record;v_inserted integer:=0;v_resolved integer:=0;v_pending integer:=0;v_unaccounted integer:=0;
 v_examined integer:=0;v_remaining integer:=0;v_prior integer:=0;v_rows integer;v_after uuid;v_last uuid;v_cursor jsonb;
BEGIN
 IF NOT pg_try_advisory_xact_lock(hashtext('event_venue_link_review_cleanup')) THEN RETURN jsonb_build_object('skipped',true);END IF;
 update public.review_queue r
  set status = 'resolved',
      resolved_at = now(),
      details = coalesce(r.details, '{}'::jsonb) || jsonb_build_object(
        'resolution', case when e.venue_id is not null then 'venue_linked' when api_private.event_has_verified_nonfixed_location(e.id,e.field_provenance) then 'verified_nonfixed_location' else 'event_no_longer_actionable' end,
        'venue_id', e.venue_id,
        'resolved_automatically', true
      )
  from public.events e
  where r.entity_type = 'event'
    and r.entity_id = e.id
    and r.review_type = 'venue_link_candidate'
    and r.status = 'pending'
    and r.resolved_by is null and r.resolved_at is null
    and not (coalesce(r.details, '{}'::jsonb) ?| array[
      'manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed'])
    and coalesce(r.details->>'hard_blocker','false') <> 'true'
    and not exists (
      select 1 from public.event_quality_issues i
      where i.event_id=e.id and i.issue_code='NAMED_VENUE_UNLINKED'
        and (i.reviewed_by is not null or i.status='open' and
          (i.reviewed_at is not null or i.resolved_at is not null or i.resolution is not null
            or coalesce(i.evidence, '{}'::jsonb) ?| array[
              'manual_hold','manual_review_required','governance_resolution']
            or i.evidence->>'hard_blocker'='true'))
    )
    and (
      e.venue_id is not null
      or e.duplicate_of_id is not null
      or not e.is_public
      or e.start_date < now() - interval '1 day'
      or nullif(btrim(e.venue_name), '') is null
      or api_private.event_has_verified_nonfixed_location(e.id,e.field_provenance)
    );
  get diagnostics v_resolved = row_count;
 SELECT action->'venue_link_review_cursor' INTO v_cursor FROM public.admin_automations WHERE slug='event_venue_link';
 IF pg_input_is_valid(v_cursor->>'event_id','uuid') THEN
  v_after:=(v_cursor->>'event_id')::uuid;
  IF pg_input_is_valid(v_cursor->>'unaccounted','integer') THEN v_prior:=greatest(0,(v_cursor->>'unaccounted')::integer);END IF;
 END IF;
 IF v_after IS NOT NULL AND NOT EXISTS(
  SELECT 1 FROM public.events e WHERE e.id>v_after AND e.is_public AND e.duplicate_of_id IS NULL
   AND e.start_date>=now()-interval '1 day' AND e.venue_id IS NULL AND nullif(btrim(e.venue_name),'') IS NOT NULL
   AND NOT EXISTS(SELECT 1 FROM public.review_queue q WHERE q.entity_type='event' AND q.entity_id=e.id AND q.review_type='venue_link_candidate' AND q.status='pending')
 ) THEN v_after:=NULL;v_prior:=0;END IF;
 FOR v_event IN
  SELECT e.id,e.venue_name,e.field_provenance,e.data_source,e.external_id,e.address FROM public.events e
  WHERE (v_after IS NULL OR e.id>v_after) AND e.is_public AND e.duplicate_of_id IS NULL
   AND e.start_date>=now()-interval '1 day' AND e.venue_id IS NULL AND nullif(btrim(e.venue_name),'') IS NOT NULL
   AND NOT EXISTS(SELECT 1 FROM public.review_queue q WHERE q.entity_type='event' AND q.entity_id=e.id AND q.review_type='venue_link_candidate' AND q.status='pending')
  ORDER BY e.id LIMIT 25
 LOOP
  v_examined:=v_examined+1;v_last:=v_event.id;
  IF api_private.event_source_lists_multiple_venues(v_event.id,v_event.data_source,v_event.external_id,v_event.venue_name,v_event.address)
   OR api_private.event_has_verified_nonfixed_location(v_event.id,v_event.field_provenance)
   OR api_private.event_source_confirms_park_location(v_event.id,v_event.data_source,v_event.external_id,v_event.venue_name,v_event.address)
   OR api_private.event_source_confirms_ticketmaster_location(v_event.id,v_event.data_source,v_event.external_id,v_event.venue_name,v_event.address) THEN CONTINUE;END IF;
  INSERT INTO public.review_queue(entity_type,entity_id,review_type,status,details)
  VALUES('event',v_event.id,'venue_link_candidate','pending',jsonb_build_object('event_venue_name',v_event.venue_name,
   'candidates','[]'::jsonb,'source','venue_quality_v2','resolution','no_precision_match','ambiguous',true))
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_rows=ROW_COUNT;v_inserted:=v_inserted+v_rows;
  IF NOT EXISTS(SELECT 1 FROM public.review_queue q WHERE q.entity_type='event' AND q.entity_id=v_event.id AND q.review_type='venue_link_candidate' AND q.status='pending') THEN v_unaccounted:=v_unaccounted+1;END IF;
 END LOOP;
 IF v_examined>0 THEN
  UPDATE public.admin_automations SET action=jsonb_set(coalesce(action,'{}'),'{venue_link_review_cursor}',
   jsonb_build_object('event_id',v_last,'unaccounted',v_prior+v_unaccounted,'checked_at',clock_timestamp()),true)
  WHERE slug='event_venue_link';
 END IF;
 SELECT count(*) INTO v_remaining FROM public.events e WHERE (v_last IS NOT NULL AND e.id>v_last)
  AND e.is_public AND e.duplicate_of_id IS NULL AND e.start_date>=now()-interval '1 day'
  AND e.venue_id IS NULL AND nullif(btrim(e.venue_name),'') IS NOT NULL
  AND NOT EXISTS(SELECT 1 FROM public.review_queue q WHERE q.entity_type='event' AND q.entity_id=e.id AND q.review_type='venue_link_candidate' AND q.status='pending');
 SELECT count(*) INTO v_pending FROM public.review_queue WHERE entity_type='event' AND review_type='venue_link_candidate' AND status='pending';
 RETURN jsonb_build_object('inserted',v_inserted,'resolved',v_resolved,'pending',v_pending,'examined',v_examined,
  'unchecked_candidates',v_remaining,'unaccounted',CASE WHEN v_remaining=0 THEN v_prior+v_unaccounted END,
  'convergence_scope','bounded_cursor_pass','converged',v_remaining=0 AND v_prior+v_unaccounted=0);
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

-- Restore actual schedules too; the global reconciler only runs daily.
SELECT cron.schedule(coalesce(a.action->>'jobname',a.slug),a.schedule,
 public.admin_automation_effective_command(a.slug,a.action->>'command'))
FROM public.admin_automations a
WHERE a.slug IN('event_image_backfill','event_image_quality','marketplace_link_checker','marketplace_description_enhance')
 AND a.enabled AND a.lifecycle_state='active' AND a.action->>'type'='cron' AND a.schedule IS NOT NULL;

-- Match the existing underscore job instead of recreating a duplicate alias.
UPDATE public.admin_automations a SET action=jsonb_set(jsonb_set(a.action,'{jobname}','"news_fill_rss"'),'{command}',
 to_jsonb(replace(replace(a.action->>'command','"max_feeds_per_run":15','"max_feeds_per_run":3'),'"maxArticles":100','"maxArticles":20')),true)
WHERE a.slug='news_fill_rss' AND a.action->>'type'='cron'
 AND a.action->>'jobname' IN('news-fill-rss','news_fill_rss')
 AND a.action->>'command' LIKE '%/source-rss-news%';
SELECT cron.schedule('news_fill_rss',a.schedule,public.admin_automation_effective_command(a.slug,a.action->>'command'))
FROM public.admin_automations a WHERE a.slug='news_fill_rss' AND a.enabled AND a.lifecycle_state='active'
 AND a.action->>'jobname'='news_fill_rss' AND a.schedule IS NOT NULL;

