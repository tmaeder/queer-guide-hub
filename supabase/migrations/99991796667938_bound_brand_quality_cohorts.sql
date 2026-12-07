-- Both cohorts must be bounded: 200 organizations and 200 relevant brands.
-- 200 per 15 minutes covers all 5,335 relevant brands well within one day.
DO $patch$
DECLARE source text;code text;patch record;
BEGIN
 source:=pg_get_functiondef('public.refresh_business_brand_quality()'::regprocedure);
 code:=regexp_replace(pg_get_functiondef('public.refresh_business_brand_quality()'::regprocedure),'--[^'||chr(10)||']*','','g');
 IF position('v_brand_ids uuid[]' IN code)>0 THEN RETURN;END IF;
 FOR patch IN SELECT * FROM (VALUES
('v_org_ids uuid[]; v_pending bigint;','v_org_ids uuid[]; v_brand_ids uuid[]; v_pending bigint;'),
('  with actual as (','  SELECT coalesce(array_agg(id),''{}''::uuid[]) INTO v_brand_ids FROM (
    SELECT b.id FROM public.marketplace_brands b
    WHERE (b.quality_checked_at IS NULL OR b.quality_checked_at<now()-interval ''1 day'' OR b.updated_at>b.quality_checked_at)
      AND (b.product_count>0 OR b.publication_status=''published'' OR EXISTS(
        SELECT 1 FROM public.marketplace_listings l WHERE l.brand_key=b.brand_key AND l.status=''active'' AND l.duplicate_of_id IS NULL))
    ORDER BY b.quality_checked_at NULLS FIRST,b.id LIMIT 200
  ) batch;

  with actual as ('),
('    group by b.id,b.brand_key','    where b.id=ANY(v_brand_ids)
    group by b.id,b.brand_key'),
('from entity_quality_findings where entity_type=''marketplace_brand'' group by entity_id','from entity_quality_findings where entity_type=''marketplace_brand'' AND entity_id=ANY(v_brand_ids) group by entity_id')) changes(before_text,after_text)
 LOOP
  IF (length(code)-length(replace(code,patch.before_text,'')))/length(patch.before_text)<>1 THEN
   RAISE EXCEPTION 'Unexpected brand quality query: %',patch.before_text;
  END IF;
  source:=replace(source,patch.before_text,patch.after_text);
  code:=replace(code,patch.before_text,patch.after_text);
 END LOOP;
 EXECUTE source;
END $patch$;

DO $restore$
DECLARE job record;command_text text;
BEGIN
 SELECT * INTO job FROM public.admin_automations WHERE slug='business_brand_quality_refresh' AND lifecycle_state='auto_paused';
 IF NOT FOUND THEN RETURN;END IF;
 UPDATE public.admin_automations SET enabled=true,lifecycle_state='active',consecutive_failures=0,consecutive_partials=0,last_run_status=null WHERE id=job.id;
 command_text:=public.admin_automation_effective_command(job.slug,job.action->>'command');
 PERFORM cron.schedule(coalesce(job.action->>'jobname',job.slug),job.schedule,command_text);
END $restore$;
