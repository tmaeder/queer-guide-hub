BEGIN;
SET LOCAL lock_timeout = '5s';

-- Manual inserts share ingestion identity. Keep fingerprints supplied by feeds
-- intact and preserve existing identity when editors update an article.
CREATE OR REPLACE FUNCTION api_private.fill_news_article_fingerprint()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $function$
BEGIN
  NEW.fingerprint := public.news_compute_fingerprint(
    NEW.title, NEW.published_at, NEW.source_id, NEW.url
  );
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION api_private.fill_news_article_fingerprint() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE TRIGGER zz_news_article_fingerprint
BEFORE INSERT ON public.news_articles FOR EACH ROW
WHEN (NEW.fingerprint IS NULL)
EXECUTE FUNCTION api_private.fill_news_article_fingerprint();
COMMIT;
