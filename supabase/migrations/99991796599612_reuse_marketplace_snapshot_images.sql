-- Share expensive image joins and description reads across all snapshot metrics.
CREATE OR REPLACE FUNCTION public.run_marketplace_quality_snapshot()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
 SET work_mem TO '64MB'
AS $function$
DECLARE v_stats jsonb; v_snapshot_id bigint;
BEGIN
  WITH active_listings AS MATERIALIZED (
    SELECT department,btrim(coalesce(description,'')) description,images,merchant_id,
      link_checked_at,last_seen_at,attributes_extracted_at,content_rating,subcategory_group,subcategory,tagged_at
    FROM public.marketplace_listings WHERE status='active'
  ), linked_images AS MATERIALIZED (
    SELECT ial.entity_id,ia.id,ia.width,ia.height,ia.optimization_status,ia.alt_text
    FROM public.image_asset_links ial JOIN public.image_assets ia ON ia.id=ial.asset_id
    WHERE ial.entity_type='marketplace_listing'
  ), image_states AS MATERIALIZED (
    SELECT entity_id,bool_or(optimization_status='failed') failed,
      bool_or(optimization_status IN('optimized','cdn_optimized')) optimized,
      bool_or(width IS NULL OR height IS NULL) dimensions_missing,
      bool_or(coalesce(btrim(alt_text),'')='') alt_missing
    FROM linked_images GROUP BY entity_id
  ), boiler AS (
    SELECT md5(lower(description)) h, count(*) n
    FROM active_listings WHERE description<>''
    GROUP BY 1 HAVING count(*)>5
  ), pixel_sample AS (
    SELECT ia.id,ia.width
    FROM linked_images ia JOIN public.marketplace_listings ml ON ml.id=ia.entity_id
    WHERE ml.status='active'
      AND ia.width IS NOT NULL AND ia.width>0
    ORDER BY md5(ia.id::text||date_trunc('month',now())::text)
    LIMIT 500
  ), l AS (
    SELECT count(*) active_total,
      count(*) FILTER(WHERE department='other') dept_other,
      count(*) FILTER(WHERE description='') no_description,
      count(*) FILTER(WHERE length(description) BETWEEN 1 AND 79) thin_description,
      count(*) FILTER(WHERE coalesce(array_length(images,1),0)=0) no_image,
      count(*) FILTER(WHERE merchant_id IS NULL) no_merchant_id,
      count(*) FILTER(WHERE link_checked_at IS NULL) link_never_checked,
      count(*) FILTER(WHERE (link_checked_at IS NULL OR link_checked_at<now()-interval '30 days')
                            AND (last_seen_at IS NULL OR last_seen_at<now()-interval '30 days')) link_stale_30d,
      count(*) FILTER(WHERE attributes_extracted_at IS NULL) attributes_pending,
      count(*) FILTER(WHERE content_rating='sfw' AND (
        subcategory_group IN ('dildos','vibrators','anal_toys','cock_rings','chastity','masturbators','sex_toys')
        OR (subcategory_group='pup_play' AND lower(coalesce(subcategory,'')) ~ 'pup[ _-](hoods?|masks?)')
        OR (subcategory_group='impact_play' AND lower(coalesce(subcategory,'')) ~ 'pain[ _&-]+punishment')
      )) safety_conflicts,
      count(*) FILTER(WHERE tagged_at IS NOT NULL) tagged
    FROM active_listings
  ) SELECT jsonb_build_object(
    'active_total',l.active_total,'dept_other',l.dept_other,'no_description',l.no_description,
    'thin_description',l.thin_description,'boilerplate_rows',coalesce((SELECT sum(n) FROM boiler),0),
    'boilerplate_groups',coalesce((SELECT count(*) FROM boiler),0),'no_image',l.no_image,
    'no_merchant_id',l.no_merchant_id,'source_link_missing',(SELECT count(*) FROM public.marketplace_listings x WHERE x.status='active' AND NOT EXISTS(SELECT 1 FROM public.marketplace_listing_sources s WHERE s.listing_id=x.id)),
    'link_never_checked',l.link_never_checked,'link_stale_30d',l.link_stale_30d,
    'attributes_pending',l.attributes_pending,'variant_rows',(SELECT count(*) FROM public.marketplace_listing_variants),
    'variant_listings',(SELECT count(DISTINCT listing_id) FROM public.marketplace_listing_variants),
    'image_opt_failed',(SELECT count(*) FROM image_states WHERE failed),
    'image_opt_missing',(SELECT count(*) FROM public.marketplace_listings x WHERE x.status='active' AND NOT EXISTS(SELECT 1 FROM image_states ims WHERE ims.entity_id=x.id AND ims.optimized)),
    'image_dimensions_missing',(SELECT count(*) FROM image_states WHERE dimensions_missing),
    'image_pixel_sample_size',(SELECT count(*) FROM pixel_sample),
    'image_under_600px',(SELECT count(*) FROM pixel_sample WHERE width<600),
    'image_under_800px',(SELECT count(*) FROM pixel_sample WHERE width<800),
    'image_under_600px_pct',(SELECT coalesce(round(100.0*count(*) FILTER(WHERE width<600)/nullif(count(*),0),1),0) FROM pixel_sample),
    'alt_text_missing',(SELECT count(*) FROM image_states WHERE alt_missing),
    'safety_conflicts',l.safety_conflicts,'inactive_unexplained',(SELECT count(*) FROM public.marketplace_listings WHERE status='inactive' AND archived_reason IS NULL),
    'price_history_usd_missing',(SELECT count(*) FROM public.marketplace_price_history WHERE price_usd IS NULL),
    'variant_worker_enabled',coalesce((SELECT enabled::int FROM public.admin_automations WHERE slug='marketplace_variant_backfill'),0),
    'variant_worker_failures',coalesce((SELECT consecutive_failures FROM public.admin_automations WHERE slug='marketplace_variant_backfill'),0),
    'variant_last_productive_hours',coalesce((SELECT round(extract(epoch FROM(now()-max(finished_at)))/3600) FROM public.admin_automation_runs WHERE automation_slug='marketplace_variant_backfill' AND items_changed>0),-1),
    'link_worker_enabled',coalesce((SELECT enabled::int FROM public.admin_automations WHERE slug='marketplace_link_checker'),0),
    'link_worker_failures',coalesce((SELECT consecutive_failures FROM public.admin_automations WHERE slug='marketplace_link_checker'),0),
    'link_last_productive_hours',coalesce((SELECT round(extract(epoch FROM(now()-max(finished_at)))/3600) FROM public.admin_automation_runs WHERE automation_slug='marketplace_link_checker' AND items_changed>0),-1),
    'description_last_productive_hours',coalesce((SELECT round(extract(epoch FROM(now()-max(finished_at)))/3600) FROM public.admin_automation_runs WHERE automation_slug='marketplace_description_enhance' AND items_changed>0),-1),
    'variant_24h_examined',coalesce((SELECT sum(items_examined) FROM public.admin_automation_runs WHERE automation_slug='marketplace_variant_backfill' AND started_at>now()-interval '24 hours'),0),
    'variant_estimated_drain_hours',ceil(l.attributes_pending::numeric / greatest(coalesce((SELECT sum(items_examined) FROM public.admin_automation_runs WHERE automation_slug='marketplace_variant_backfill' AND started_at>now()-interval '24 hours'),0)::numeric/24,1)),
    'workers_no_progress_3',(SELECT count(*) FROM public.admin_automations a WHERE a.slug IN ('marketplace_variant_backfill','marketplace_link_checker','marketplace_description_enhance','marketplace_image_retry') AND CASE a.slug WHEN 'marketplace_variant_backfill' THEN l.attributes_pending>0 WHEN 'marketplace_link_checker' THEN l.link_stale_30d>0 WHEN 'marketplace_description_enhance' THEN l.no_description+l.thin_description+coalesce((SELECT sum(n) FROM boiler),0)>0 WHEN 'marketplace_image_retry' THEN EXISTS(SELECT 1 FROM public.image_assets WHERE optimization_status='failed') ELSE false END AND 3=(SELECT count(*) FROM (SELECT 1 FROM public.admin_automation_runs r WHERE r.automation_slug=a.slug AND r.finished_at IS NOT NULL ORDER BY r.started_at DESC LIMIT 3) z) AND NOT EXISTS (SELECT 1 FROM (SELECT r.items_changed,r.summary FROM public.admin_automation_runs r WHERE r.automation_slug=a.slug AND r.finished_at IS NOT NULL ORDER BY r.started_at DESC LIMIT 3) z WHERE z.items_changed>0 OR coalesce((z.summary#>>'{worker_metrics,terminal}')::int,0)>0)),
    'link_checker_24h_examined',coalesce((SELECT sum(items_examined) FROM public.admin_automation_runs WHERE automation_slug='marketplace_link_checker' AND started_at>now()-interval '24 hours'),0),
    'tagged',l.tagged,'brands_pending',(SELECT count(*) FROM public.marketplace_brands WHERE status='pending'),
    'guide_picks',(SELECT count(*) FROM public.guide_picks WHERE entity_type='marketplace' AND NOT is_orphaned),
    'enhance_queue',(SELECT count(*) FROM public.marketplace_enhance_queue)
  ) INTO v_stats FROM l;
  v_stats:=v_stats||public.marketplace_image_failure_metrics();
  INSERT INTO public.marketplace_quality_snapshots(stats) VALUES(v_stats) RETURNING id INTO v_snapshot_id;

  INSERT INTO public.marketplace_source_quality_snapshots
    (snapshot_id,source_slug,active_count,defect_count,defect_rate)
  SELECT v_snapshot_id,coalesce(nullif(l.source_type,''),'unknown'),count(*),
    count(*) FILTER(WHERE coalesce(btrim(l.description),'')='' OR l.department='other'
      OR l.merchant_id IS NULL OR coalesce(array_length(l.images,1),0)=0),
    (count(*) FILTER(WHERE coalesce(btrim(l.description),'')='' OR l.department='other'
      OR l.merchant_id IS NULL OR coalesce(array_length(l.images,1),0)=0))::numeric/count(*)
  FROM public.marketplace_listings l WHERE l.status='active'
  GROUP BY coalesce(nullif(l.source_type,''),'unknown');

  -- Backlog growth must be monotonic across three snapshots, not one noisy
  -- comparison. Open alerts are upserted; a healthy snapshot resolves them.
  WITH keys(key) AS (VALUES('attributes_pending'),('image_opt_retryable_failed'),('link_stale_30d'),('no_description')),
  series AS (
    SELECT k.key,array_agg((q.stats->>k.key)::numeric ORDER BY q.taken_at DESC) values_desc
    FROM keys k CROSS JOIN LATERAL (
      SELECT stats,taken_at FROM public.marketplace_quality_snapshots ORDER BY taken_at DESC LIMIT 3
    ) q GROUP BY k.key
  ), growing AS (
    SELECT key,values_desc FROM series WHERE cardinality(values_desc)=3
      AND values_desc[1]>values_desc[2] AND values_desc[2]>values_desc[3]
  )
  INSERT INTO public.marketplace_quality_alerts(alert_type,dedupe_key,severity,message,details)
  SELECT 'backlog_growth','backlog:'||key,'warning',key||' grew for two consecutive snapshots',
    jsonb_build_object('values',values_desc) FROM growing
  ON CONFLICT(dedupe_key) WHERE resolved_at IS NULL DO UPDATE
    SET last_seen_at=now(),details=excluded.details,message=excluded.message;

  UPDATE public.marketplace_quality_alerts a SET resolved_at=now()
  WHERE a.alert_type='backlog_growth' AND a.resolved_at IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM (VALUES('attributes_pending'),('image_opt_retryable_failed'),('link_stale_30d'),('no_description')) k(key)
      WHERE a.dedupe_key='backlog:'||k.key AND EXISTS(
        SELECT 1 FROM (
          SELECT array_agg((q.stats->>k.key)::numeric ORDER BY q.taken_at DESC) values_desc
          FROM (SELECT stats,taken_at FROM public.marketplace_quality_snapshots ORDER BY taken_at DESC LIMIT 3) q
        ) x WHERE cardinality(x.values_desc)=3 AND x.values_desc[1]>x.values_desc[2] AND x.values_desc[2]>x.values_desc[3]
      )
    );

  WITH watched(slug,has_backlog) AS (VALUES
    ('marketplace_variant_backfill',(v_stats->>'attributes_pending')::int>0),
    ('marketplace_link_checker',(v_stats->>'link_stale_30d')::int>0),
    ('marketplace_description_enhance',((v_stats->>'no_description')::int+(v_stats->>'thin_description')::int+(v_stats->>'boilerplate_rows')::int)>0),
    ('marketplace_image_retry',(v_stats->>'image_opt_retryable_failed')::int>0)),
  stalled AS (
    SELECT w.slug FROM watched w WHERE w.has_backlog AND 3=(SELECT count(*) FROM (
      SELECT 1 FROM public.admin_automation_runs r WHERE r.automation_slug=w.slug AND r.finished_at IS NOT NULL ORDER BY r.started_at DESC LIMIT 3) z)
    AND NOT EXISTS(SELECT 1 FROM (
      SELECT r.items_changed,r.summary FROM public.admin_automation_runs r WHERE r.automation_slug=w.slug AND r.finished_at IS NOT NULL ORDER BY r.started_at DESC LIMIT 3) z
      WHERE z.items_changed>0 OR coalesce((z.summary#>>'{worker_metrics,terminal}')::int,0)>0)
  )
  INSERT INTO public.marketplace_quality_alerts(alert_type,dedupe_key,severity,message,details)
  SELECT 'worker_stalled','worker:'||slug,'critical',slug||' made no progress for three runs','{}'::jsonb FROM stalled
  ON CONFLICT(dedupe_key) WHERE resolved_at IS NULL DO UPDATE SET last_seen_at=now();

  UPDATE public.marketplace_quality_alerts a SET resolved_at=now()
  WHERE a.alert_type='worker_stalled' AND a.resolved_at IS NULL AND EXISTS(
    SELECT 1 FROM (
      SELECT r.items_changed,r.summary FROM public.admin_automation_runs r
      WHERE r.automation_slug=substring(a.dedupe_key FROM 8) AND r.finished_at IS NOT NULL
      ORDER BY r.started_at DESC LIMIT 3
    ) z WHERE z.items_changed>0 OR coalesce((z.summary#>>'{worker_metrics,terminal}')::int,0)>0
  );

  WITH baseline AS (
    SELECT cur.source_slug,cur.active_count,cur.defect_rate,
      (SELECT avg(old.defect_rate) FROM public.marketplace_source_quality_snapshots old
       WHERE old.source_slug=cur.source_slug AND old.snapshot_id<>cur.snapshot_id
         AND old.snapshot_id IN(SELECT id FROM public.marketplace_quality_snapshots WHERE taken_at>now()-interval '7 days')) avg_rate
    FROM public.marketplace_source_quality_snapshots cur WHERE cur.snapshot_id=v_snapshot_id
  ), spikes AS (
    SELECT * FROM baseline WHERE active_count>=20 AND avg_rate IS NOT NULL
      AND defect_rate>=avg_rate*1.5 AND defect_rate-avg_rate>=0.05
  )
  INSERT INTO public.marketplace_quality_alerts(alert_type,dedupe_key,severity,message,details)
  SELECT 'source_defect_spike','source:'||source_slug,'warning',source_slug||' defect rate materially exceeds its seven-day baseline',
    jsonb_build_object('defect_rate',defect_rate,'baseline_rate',avg_rate,'active_count',active_count) FROM spikes
  ON CONFLICT(dedupe_key) WHERE resolved_at IS NULL DO UPDATE
    SET last_seen_at=now(),details=excluded.details,message=excluded.message;

  UPDATE public.marketplace_quality_alerts a SET resolved_at=now()
  WHERE a.alert_type='source_defect_spike' AND a.resolved_at IS NULL
    AND NOT EXISTS(
      SELECT 1 FROM public.marketplace_source_quality_snapshots cur
      WHERE cur.snapshot_id=v_snapshot_id AND 'source:'||cur.source_slug=a.dedupe_key
        AND cur.active_count>=20 AND EXISTS(
          SELECT 1 FROM (
            SELECT avg(old.defect_rate) avg_rate FROM public.marketplace_source_quality_snapshots old
            WHERE old.source_slug=cur.source_slug AND old.snapshot_id<>cur.snapshot_id
              AND old.snapshot_id IN(SELECT id FROM public.marketplace_quality_snapshots WHERE taken_at>now()-interval '7 days')
          ) b WHERE b.avg_rate IS NOT NULL AND cur.defect_rate>=b.avg_rate*1.5 AND cur.defect_rate-b.avg_rate>=0.05
        )
    );

  DELETE FROM public.marketplace_quality_snapshots WHERE taken_at<now()-interval '400 days';
  RETURN v_stats;
END;
$function$

;

-- Full read-only aggregate measured 81s after sharing scans, before writes/alerts.
DO $registry$
DECLARE job record;command_text text:='SET statement_timeout=''180s''; SELECT public.run_marketplace_quality_snapshot();';
BEGIN
 SELECT * INTO job FROM public.admin_automations WHERE slug='marketplace_quality_snapshot'
  AND (lifecycle_state='auto_paused' OR (enabled AND lifecycle_state='active'));
 IF FOUND THEN
  UPDATE public.admin_automations SET action=coalesce(action,'{}')||jsonb_build_object('type','cron','jobname',coalesce(job.action->>'jobname',job.slug),'command',command_text),
   enabled=true,lifecycle_state='active',
   consecutive_failures=CASE WHEN job.lifecycle_state='auto_paused' THEN 0 ELSE consecutive_failures END,
   consecutive_partials=CASE WHEN job.lifecycle_state='auto_paused' THEN 0 ELSE consecutive_partials END WHERE id=job.id;
  PERFORM cron.schedule(coalesce(job.action->>'jobname',job.slug),job.schedule,public.admin_automation_effective_command(job.slug,command_text));
 END IF;
END $registry$;
