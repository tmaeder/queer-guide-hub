BEGIN;

-- RLS prevents a non-leakproof ILIKE predicate from using these indexes in
-- direct PostgREST queries. Staff who already have full editorial visibility
-- can use the indexed predicate inside the guarded functions below.
CREATE FUNCTION api_private.admin_search_news_articles(p_pattern text)
RETURNS SETOF public.news_articles
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR api_private.has_any_role_jwt(
    ARRAY['admin','moderator','editor']::public.app_role[]
  ) IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Editorial role required' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT article.* FROM public.news_articles article
    WHERE article.title ILIKE p_pattern;
END;
$function$;

CREATE FUNCTION api_private.admin_search_marketplace_listings(p_pattern text)
RETURNS SETOF public.marketplace_listings
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR api_private.has_any_role_jwt(
    ARRAY['admin','moderator','editor']::public.app_role[]
  ) IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Editorial role required' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT listing.* FROM public.marketplace_listings listing
    WHERE listing.title ILIKE p_pattern;
END;
$function$;

CREATE FUNCTION public.admin_search_news_articles(p_pattern text)
RETURNS SETOF public.news_articles
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $function$
  SELECT * FROM api_private.admin_search_news_articles(p_pattern);
$function$;

CREATE FUNCTION public.admin_search_marketplace_listings(p_pattern text)
RETURNS SETOF public.marketplace_listings
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $function$
  SELECT * FROM api_private.admin_search_marketplace_listings(p_pattern);
$function$;

REVOKE ALL ON FUNCTION
  public.admin_search_news_articles(text), api_private.admin_search_news_articles(text),
  public.admin_search_marketplace_listings(text), api_private.admin_search_marketplace_listings(text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.admin_search_news_articles(text), api_private.admin_search_news_articles(text),
  public.admin_search_marketplace_listings(text), api_private.admin_search_marketplace_listings(text)
TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
