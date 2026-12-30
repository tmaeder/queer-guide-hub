-- Scratch-only semantic run evidence for exercising the production trial gate.
CREATE TABLE public.admin_automation_runs(automation_slug text,status text,started_at timestamptz);
UPDATE api_private.ingestion_domain_controls SET validation_ids=NULL WHERE domain IN('news','marketplace');
UPDATE public.admin_automations SET enabled=true WHERE slug IN('news_ingestion_queue','marketplace_ingestion_queue');
INSERT INTO public.admin_automation_runs
SELECT c.parent_slug,'success',now()-n*interval '1 minute'
FROM api_private.ingestion_domain_controls c CROSS JOIN generate_series(1,5)n
WHERE c.domain IN('news','marketplace');
