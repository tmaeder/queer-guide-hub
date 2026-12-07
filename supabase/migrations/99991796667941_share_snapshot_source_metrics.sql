-- Source metrics must reuse the same listing snapshot as overall metrics.
-- The previous second full scan timed out at 180s after the first aggregate.
DO $patch$
DECLARE source text;code text;patch record;
BEGIN
 source:=pg_get_functiondef('public.run_marketplace_quality_snapshot()'::regprocedure);
 code:=regexp_replace(pg_get_functiondef('public.run_marketplace_quality_snapshot()'::regprocedure),'--[^'||chr(10)||']*','','g');
 IF position('v_source_stats jsonb' IN code)>0 THEN RETURN;END IF;
 FOR patch IN SELECT * FROM (VALUES
('DECLARE v_stats jsonb; v_snapshot_id bigint;','DECLARE v_stats jsonb; v_source_stats jsonb; v_snapshot_id bigint;'),
('SELECT department,btrim(coalesce(description,'''')) description,images,merchant_id,','SELECT source_type,department,btrim(coalesce(description,'''')) description,images,merchant_id,'),
('  ) INTO v_stats FROM l;','  ), (SELECT coalesce(jsonb_agg(to_jsonb(by_source)),''[]''::jsonb) FROM (
    SELECT coalesce(nullif(source_type,''''),''unknown'') source_slug,count(*) active_count,
      count(*) FILTER(WHERE description='''' OR department=''other'' OR merchant_id IS NULL OR coalesce(array_length(images,1),0)=0) defect_count,
      (count(*) FILTER(WHERE description='''' OR department=''other'' OR merchant_id IS NULL OR coalesce(array_length(images,1),0)=0))::numeric/count(*) defect_rate
    FROM active_listings GROUP BY coalesce(nullif(source_type,''''),''unknown'')
  ) by_source) INTO v_stats,v_source_stats FROM l;'),
('  INSERT INTO public.marketplace_source_quality_snapshots
    (snapshot_id,source_slug,active_count,defect_count,defect_rate)
  SELECT v_snapshot_id,coalesce(nullif(l.source_type,''''),''unknown''),count(*),
    count(*) FILTER(WHERE coalesce(btrim(l.description),'''')='''' OR l.department=''other''
      OR l.merchant_id IS NULL OR coalesce(array_length(l.images,1),0)=0),
    (count(*) FILTER(WHERE coalesce(btrim(l.description),'''')='''' OR l.department=''other''
      OR l.merchant_id IS NULL OR coalesce(array_length(l.images,1),0)=0))::numeric/count(*)
  FROM public.marketplace_listings l WHERE l.status=''active''
  GROUP BY coalesce(nullif(l.source_type,''''),''unknown'');','  INSERT INTO public.marketplace_source_quality_snapshots
    (snapshot_id,source_slug,active_count,defect_count,defect_rate)
  SELECT v_snapshot_id,source_slug,active_count,defect_count,defect_rate
  FROM jsonb_to_recordset(v_source_stats) metrics(source_slug text,active_count bigint,defect_count bigint,defect_rate numeric);')) changes(before_text,after_text)
 LOOP
  IF (length(code)-length(replace(code,patch.before_text,'')))/length(patch.before_text)<>1 THEN
   RAISE EXCEPTION 'Unexpected source snapshot query: %',patch.before_text;
  END IF;
  source:=replace(source,patch.before_text,patch.after_text);
  code:=replace(code,patch.before_text,patch.after_text);
 END LOOP;
 EXECUTE source;
END $patch$;

DO $budget$
DECLARE job record;command_text text:='SET statement_timeout=''240s''; SELECT public.run_marketplace_quality_snapshot();';
BEGIN
 SELECT * INTO job FROM public.admin_automations WHERE slug='marketplace_quality_snapshot'
   AND (lifecycle_state='auto_paused' OR (enabled AND lifecycle_state='active'));
 IF NOT FOUND THEN RETURN;END IF;
 UPDATE public.admin_automations SET action=coalesce(action,'{}')||jsonb_build_object('type','cron','jobname',coalesce(job.action->>'jobname',job.slug),'command',command_text),
   enabled=true,lifecycle_state='active',
   consecutive_failures=CASE WHEN job.lifecycle_state='auto_paused' THEN 0 ELSE consecutive_failures END,
   consecutive_partials=CASE WHEN job.lifecycle_state='auto_paused' THEN 0 ELSE consecutive_partials END WHERE id=job.id;
 PERFORM cron.schedule(coalesce(job.action->>'jobname',job.slug),job.schedule,public.admin_automation_effective_command(job.slug,command_text));
END $budget$;
