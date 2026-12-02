-- Short prefixes cannot be similar to long titles. Keep their fuzzy index compact.
create index concurrently if not exists search_documents_short_title_trgm_gist
  on public.search_documents using gist (title extensions.gist_trgm_ops(siglen=64))
  where cardinality(extensions.show_trgm(title)) <= 16;
