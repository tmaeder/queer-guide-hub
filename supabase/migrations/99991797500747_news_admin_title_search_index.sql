-- Match the CMS title ILIKE filter in live, archived, and merged views.
CREATE INDEX CONCURRENTLY IF NOT EXISTS news_articles_title_trgm_idx
ON public.news_articles USING gin (title extensions.gin_trgm_ops);
