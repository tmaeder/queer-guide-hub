CREATE INDEX CONCURRENTLY IF NOT EXISTS ingestion_staging_reconcile_cursor_idx ON public.ingestion_staging(target_table,created_at,id) WHERE disposition IN('pending','approved');
