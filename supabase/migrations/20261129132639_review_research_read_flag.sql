-- Read the decision-ready bit without detoasting every research payload.
SET LOCAL lock_timeout='3s';
ALTER TABLE public.admin_review_research_jobs
 ADD COLUMN review_decision_ready boolean GENERATED ALWAYS AS ((outcome->>'decision_ready')='true') STORED;
ALTER TABLE public.admin_review_research_jobs SET (
 autovacuum_vacuum_scale_factor=0.02,
 autovacuum_vacuum_threshold=100,
 autovacuum_analyze_scale_factor=0.02,
 autovacuum_analyze_threshold=100
);
