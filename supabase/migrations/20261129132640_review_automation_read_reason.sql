-- Classification needs only this reason, not the full automation evidence.
SET LOCAL lock_timeout='3s';
ALTER TABLE public.admin_review_automation_jobs
 ADD COLUMN review_block_reason text GENERATED ALWAYS AS (outcome->>'reason') STORED;
ALTER TABLE public.admin_review_automation_jobs SET (
 autovacuum_vacuum_scale_factor=0.02,
 autovacuum_vacuum_threshold=100,
 autovacuum_analyze_scale_factor=0.02,
 autovacuum_analyze_threshold=100
);
