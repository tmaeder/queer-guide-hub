-- The existing normalized-title index cannot serve the CMS's raw-title ILIKE.
CREATE INDEX CONCURRENTLY IF NOT EXISTS marketplace_listings_title_trgm_idx
ON public.marketplace_listings USING gin (title extensions.gin_trgm_ops);
