set lock_timeout = '5s';
set statement_timeout = '30s';

-- Frequent document/embedding refreshes otherwise leave tens of thousands of
-- dead rows before default autovacuum thresholds trigger index cleanup.
alter table public.search_documents set (
  autovacuum_vacuum_scale_factor = 0.02,
  autovacuum_vacuum_threshold = 100,
  autovacuum_analyze_scale_factor = 0.02,
  autovacuum_analyze_threshold = 100
);

alter table public.search_embeddings set (
  autovacuum_vacuum_scale_factor = 0.05,
  autovacuum_vacuum_threshold = 100,
  autovacuum_analyze_scale_factor = 0.02,
  autovacuum_analyze_threshold = 100
);

reset lock_timeout;
reset statement_timeout;
