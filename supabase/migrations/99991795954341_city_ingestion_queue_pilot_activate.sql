-- Applied only after the endpoint and rollback-only lease tests passed.
UPDATE public.admin_automations SET enabled=true,lifecycle_state='active',updated_at=now()
WHERE slug='city_ingestion_pilot' AND lifecycle_state='paused';
-- An empty-queue pass verifies the deployed stage wiring without publishing fixtures.
UPDATE api_private.city_ingestion_queue SET pending=true,generation=generation+1,
 next_attempt_at=now(),updated_at=now() WHERE singleton;
SELECT public.sync_automations_to_cron(true);
SELECT public.dispatch_city_ingestion_pilot();
