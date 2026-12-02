-- Single-statement migration: run outside a transaction to keep writes available.
-- Keep GIN; the longer GiST signature prunes short-prefix false matches.
create index concurrently if not exists search_documents_title_trgm_gist
  on public.search_documents using gist (title extensions.gist_trgm_ops(siglen=64));
