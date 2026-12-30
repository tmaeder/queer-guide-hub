BEGIN;
DO $test$
BEGIN
 -- Bootstrap includes a genuinely pending marketplace asset, so the throughput
 -- branch executes rather than passing because the image queue is empty.
 PERFORM public.marketplace_quality_completion_supervisor();
 IF NOT EXISTS(SELECT 1 FROM public.admin_automations WHERE slug='marketplace_image_optimize'
  AND NOT enabled AND lifecycle_state='auto_paused' AND consecutive_failures=3)
 THEN RAISE EXCEPTION 'throughput supervisor cleared an automatic pause'; END IF;
 IF (SELECT count(*) FROM public.admin_automations WHERE slug IN('news_podcast_text','logo_quality_refresh'))<>2
 THEN RAISE EXCEPTION 'existing cron jobs not registered'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.admin_automations WHERE slug='news_podcast_text'
  AND schedule='*/5 * * * *' AND action->>'command'='select 1;')
 THEN RAISE EXCEPTION 'existing command or schedule changed'; END IF;
 UPDATE public.admin_automations SET enabled=true,lifecycle_state='active',consecutive_failures=2
 WHERE slug='marketplace_image_optimize';
 PERFORM public.marketplace_quality_completion_supervisor();
 IF (SELECT consecutive_failures FROM public.admin_automations WHERE slug='marketplace_image_optimize')<>2
 THEN RAISE EXCEPTION 'throughput supervisor erased failures'; END IF;
END $test$;
ROLLBACK;
