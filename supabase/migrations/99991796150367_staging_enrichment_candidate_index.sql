-- Enrichment's oldest-first selector timed out against the disposition index,
-- scanning ~33k pending rows before filtering by domain and enrichment state.
set local lock_timeout = '5s';

create index ingestion_staging_enrichment_pending_idx
  on public.ingestion_staging (target_table, created_at, id)
  where enrichment_status = 'pending'
    and disposition = 'pending'
    and normalized_data is not null;

