-- The optimizer failed in its claim RPC at PostgREST's 8-second limit.
-- Keep the existing claim semantics and make empty/cohort scans cheap.
SET lock_timeout = '5s';
CREATE INDEX IF NOT EXISTS image_assets_active_pending_fifo_idx
  ON public.image_assets(created_at,id)
  WHERE status='active' AND optimization_status='pending';
CREATE INDEX IF NOT EXISTS image_asset_links_marketplace_asset_idx
  ON public.image_asset_links(asset_id)
  WHERE entity_type='marketplace_listing';
RESET lock_timeout;

CREATE OR REPLACE FUNCTION public.marketplace_quality_completion_supervisor()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_active integer; v_attr integer; v_stale integer; v_healthy integer;
  v_tax_pending integer; v_other integer; v_model_pending integer;
  v_desc_recovery integer; v_image_pending integer; v_image_retry_due integer;
  v_changed boolean:=false;
BEGIN
  SELECT count(*),count(*) FILTER(WHERE attributes_extracted_at IS NULL),
    count(*) FILTER(WHERE (link_checked_at IS NULL OR link_checked_at<now()-interval '30 days')
      AND (last_seen_at IS NULL OR last_seen_at<now()-interval '30 days')),
    count(*) FILTER(WHERE department='other'),count(*) FILTER(WHERE taxonomy_version<4),
    count(*) FILTER(WHERE taxonomy_version=4 AND subcategory_group='other'
      AND coalesce(taxonomy_model_status,'pending') IN('pending','failed')
      AND taxonomy_model_attempts<3)
  INTO v_active,v_attr,v_stale,v_other,v_tax_pending,v_model_pending
  FROM public.marketplace_listings WHERE status='active';
  SELECT count(*) INTO v_healthy FROM public.marketplace_listings ml
  WHERE ml.status='active' AND EXISTS(SELECT 1 FROM public.image_asset_links ial
    JOIN public.image_assets ia ON ia.id=ial.asset_id
    WHERE ial.entity_type='marketplace_listing' AND ial.entity_id=ml.id
      AND ia.optimization_status IN('optimized','cdn_optimized'));
  SELECT count(*) INTO v_desc_recovery FROM public.marketplace_listings
  WHERE status='active' AND length(coalesce(btrim(description),''))<=20
    AND NOT(coalesce(description_i18n,'{}'::jsonb)?'_recovery_checked_at');
  SELECT count(*) FILTER(WHERE ia.optimization_status='pending'),
    count(*) FILTER(WHERE (ia.optimization_status='failed' AND
      CASE WHEN coalesce(ia.metadata->>'optimization_attempts','')~'^\d+$'
        THEN (ia.metadata->>'optimization_attempts')::int ELSE 0 END<3)
      OR (ia.optimization_status='pending' AND
        CASE WHEN coalesce(ia.metadata->>'optimization_attempts','')~'^\d+$'
          THEN (ia.metadata->>'optimization_attempts')::int ELSE 0 END BETWEEN 1 AND 2))
  INTO v_image_pending,v_image_retry_due
  FROM public.image_assets ia WHERE ia.status='active' AND EXISTS(
    SELECT 1 FROM public.image_asset_links ial JOIN public.marketplace_listings ml ON ml.id=ial.entity_id
    WHERE ial.asset_id=ia.id AND ial.entity_type='marketplace_listing' AND ml.status='active');

  IF v_attr=0 THEN
    UPDATE public.admin_automations SET schedule='*/10 * * * *',updated_at=now()
    WHERE slug='marketplace_variant_backfill' AND schedule<>'*/10 * * * *'; v_changed:=v_changed OR FOUND;
  END IF;
  IF v_stale<=ceil(v_active*0.05) THEN
    UPDATE public.admin_automations SET schedule='0 * * * *',updated_at=now()
    WHERE slug='marketplace_link_checker' AND schedule<>'0 * * * *'; v_changed:=v_changed OR FOUND;
  END IF;
  -- A throughput supervisor must never undo an operator pause or circuit breaker.
  -- Failed assets are supplied by the separate retry lane, not this claim RPC.
  UPDATE public.admin_automations SET
    schedule=CASE WHEN v_image_pending>0 THEN '*/2 * * * *' ELSE '*/15 * * * *' END,
    updated_at=now()
  WHERE slug='marketplace_image_optimize' AND enabled AND lifecycle_state='active'
    AND schedule IS DISTINCT FROM CASE WHEN v_image_pending>0 THEN '*/2 * * * *' ELSE '*/15 * * * *' END;
  v_changed:=v_changed OR FOUND;
  IF v_tax_pending=0 THEN
    UPDATE public.admin_automations SET enabled=false,updated_at=now()
    WHERE slug='marketplace_taxonomy_v3_backfill' AND enabled; v_changed:=v_changed OR FOUND;
  END IF;
  IF v_model_pending=0 THEN
    UPDATE public.admin_automations SET enabled=false,updated_at=now()
    WHERE slug='marketplace_taxonomy_classify' AND enabled; v_changed:=v_changed OR FOUND;
  END IF;
  IF v_desc_recovery=0 THEN
    UPDATE public.admin_automations SET schedule='0 * * * *',updated_at=now()
    WHERE slug='marketplace_description_enhance' AND schedule<>'0 * * * *'; v_changed:=v_changed OR FOUND;
  END IF;
  IF v_changed THEN PERFORM public.sync_automations_to_cron(true); END IF;
  RETURN jsonb_build_object('active',v_active,'attributes_pending',v_attr,
    'link_stale_30d',v_stale,'healthy_image_listings',v_healthy,
    'taxonomy_pending',v_tax_pending,'department_other',v_other,
    'taxonomy_model_pending',v_model_pending,'description_recovery_pending',v_desc_recovery,
    'image_pending',v_image_pending,'image_retry_due',v_image_retry_due,'schedule_changed',v_changed);
END;
$function$;

-- Adopt existing jobs verbatim; do not recreate, reschedule, or execute them.
DO $registry$
DECLARE j record; v_slug text;
BEGIN
 FOR j IN SELECT jobname,schedule,command FROM cron.job WHERE jobname IN (
  'news_podcast_text_health','news_podcast_text','gayout-weekly-sync',
  'logo-quality-refresh','logo-quality-repair')
 LOOP
  v_slug:=lower(regexp_replace(j.jobname,'[^a-zA-Z0-9]+','_','g'));
  IF NOT EXISTS(SELECT 1 FROM public.admin_automations a
    WHERE coalesce(a.action->>'jobname',a.slug)=j.jobname OR a.slug=v_slug) THEN
   INSERT INTO public.admin_automations(slug,name,description,managed_by,enabled,trigger,conditions,action,schedule,lifecycle_state)
   VALUES(v_slug,replace(j.jobname,'_',' '),
    'Existing production job adopted into the automation registry; original command and cadence preserved.',
    'system',true,'{"type":"schedule"}'::jsonb,'[]'::jsonb,
    jsonb_build_object('type','cron','jobname',j.jobname,'command',j.command),j.schedule,'active');
  END IF;
 END LOOP;
END $registry$;
