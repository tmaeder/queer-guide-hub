BEGIN;
DO $test$
DECLARE v_result jsonb;
BEGIN
 UPDATE public.admin_automations SET enabled=false WHERE slug='marketplace_image_optimize';
 IF public.dispatch_marketplace_image_optimizer()->>'skipped'<>'paused' THEN RAISE EXCEPTION 'pause ignored'; END IF;
 UPDATE public.admin_automations SET enabled=true WHERE slug='marketplace_image_optimize';
 v_result:=public.dispatch_marketplace_image_optimizer();
 IF NOT v_result ? 'request_id' THEN RAISE EXCEPTION 'pending images not dispatched'; END IF;
 UPDATE public.image_assets SET optimization_status='optimized';
 v_result:=public.dispatch_marketplace_image_optimizer();
 IF v_result->>'skipped'<>'no_pending_marketplace_images' THEN RAISE EXCEPTION 'idle gate failed'; END IF;
 IF has_function_privilege('anon','public.dispatch_marketplace_image_optimizer()','execute')
 THEN RAISE EXCEPTION 'optimizer dispatch public'; END IF;
END $test$;
ROLLBACK;
