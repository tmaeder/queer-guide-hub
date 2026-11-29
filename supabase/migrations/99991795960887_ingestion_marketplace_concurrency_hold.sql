-- Finalization stayed healthy, but a later relevance-stage failure did not pass
-- the throughput health gate. Retain validated news limits; revert extra wakes.
UPDATE public.admin_automations SET action=action||'{"max_wake_requests":1}'::jsonb,updated_at=now()
WHERE slug='ingestion_queue_dispatch';
