-- Erasure clears reviewer attribution across all rows. Without these indexes,
-- the ingestion scan alone can exhaust the authenticated RPC statement timeout.
-- Production indexes are built concurrently before recording this migration.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

create index if not exists ingestion_staging_reviewed_by_erasure_idx
  on public.ingestion_staging (reviewed_by) where reviewed_by is not null;
create index if not exists tag_suggestions_reviewed_by_erasure_idx
  on public.tag_suggestions (reviewed_by) where reviewed_by is not null;
