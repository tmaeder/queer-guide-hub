-- Make glossary keyword lookup complete without waiting for thousands of
-- expensive HNSW insertions. The previous migration queued every missing
-- document; the normal drain will attach its vector in bounded batches.
-- Serialize with that drain so it cannot delete a document mid-backfill.
select pg_advisory_xact_lock(hashtext('search_reindex_drain'));

-- Only the embedding-copy trigger is paused, within this transaction.
-- Safety gating and all other document triggers remain active.
alter table public.search_documents disable trigger trg_sd_pull_embedding;
select public.search_documents_index_tags();
alter table public.search_documents enable trigger trg_sd_pull_embedding;

do $verify$
begin
  if exists (
    select 1 from public.unified_tags t
    where t.status='active' and t.merged_into_id is null and t.deprecated_at is null
      and t.publication_role in ('article', 'utility') and not t.restoration_review_required
      and not exists (
        select 1 from public.search_documents d where d.entity_type='tag' and d.entity_id=t.id
      )
  ) then
    raise exception 'Eligible glossary tags missing from keyword search';
  end if;
end
$verify$;
