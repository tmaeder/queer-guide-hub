-- 99991797459653_review_live_staging_lookup
--
-- TODO: why this migration exists.

-- Let review liveness scans read pending IDs without loading staging payloads.
CREATE INDEX CONCURRENTLY IF NOT EXISTS ingestion_staging_live_review_id_idx
ON public.ingestion_staging(id)
WHERE review_status='pending_review' AND disposition='pending';
