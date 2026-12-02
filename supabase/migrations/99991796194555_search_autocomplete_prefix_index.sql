-- Run outside a transaction: keep writes available during index construction.
create index concurrently if not exists search_documents_title_prefix
  on public.search_documents (lower(title) text_pattern_ops);
