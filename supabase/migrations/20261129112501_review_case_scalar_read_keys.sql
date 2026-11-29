-- Counts and sorting must not decompress item/members for every active case.
-- Generated values follow every writer, including refresh, reconcile and undo.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
ALTER TABLE public.admin_review_cases
 ADD COLUMN review_member_count integer GENERATED ALWAYS AS (jsonb_array_length(members)) STORED,
 ADD COLUMN review_queue_type text GENERATED ALWAYS AS (item->>'queue_type') STORED,
 ADD COLUMN review_staging_id uuid GENERATED ALWAYS AS (CASE WHEN item->>'queue_type'='staging' THEN (item->>'id')::uuid END) STORED,
 ADD COLUMN review_risk text GENERATED ALWAYS AS (item->>'risk') STORED,
 ADD COLUMN review_confidence numeric GENERATED ALWAYS AS ((item->>'confidence_score')::numeric) STORED;

ANALYZE public.admin_review_cases;
