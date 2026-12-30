-- Read-only production authorization regression; all temporary state rolls back.
BEGIN ISOLATION LEVEL REPEATABLE READ;
CREATE TEMP TABLE expected_news_visibility AS
SELECT id, archived_at IS NULL AS public_visible
FROM public.news_articles WHERE published_at IS NOT NULL;
GRANT SELECT ON expected_news_visibility TO anon, authenticated;

SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '{}', true);
DO $$
BEGIN
  IF EXISTS (
    (SELECT id FROM public.news_articles EXCEPT SELECT id FROM expected_news_visibility WHERE public_visible)
    UNION ALL
    (SELECT id FROM expected_news_visibility WHERE public_visible EXCEPT SELECT id FROM public.news_articles)
  ) THEN RAISE EXCEPTION 'Anonymous news visibility changed'; END IF;
END $$;
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"role":"authenticated"}', true);
DO $$
BEGIN
  IF EXISTS (
    (SELECT id FROM public.news_articles EXCEPT SELECT id FROM expected_news_visibility WHERE public_visible)
    UNION ALL
    (SELECT id FROM expected_news_visibility WHERE public_visible EXCEPT SELECT id FROM public.news_articles)
  ) THEN RAISE EXCEPTION 'Member news visibility changed'; END IF;
END $$;
SELECT set_config('request.jwt.claims', '{"role":"authenticated","user_role":"editor"}', true);
DO $$
BEGIN
  IF EXISTS (
    (SELECT id FROM public.news_articles EXCEPT SELECT id FROM expected_news_visibility)
    UNION ALL
    (SELECT id FROM expected_news_visibility EXCEPT SELECT id FROM public.news_articles)
  ) THEN RAISE EXCEPTION 'Editor news visibility changed'; END IF;
END $$;
SELECT set_config('request.jwt.claims', '{"role":"authenticated","user_role":"moderator"}', true);
DO $$
BEGIN
  IF EXISTS (
    (SELECT id FROM public.news_articles EXCEPT SELECT id FROM expected_news_visibility)
    UNION ALL
    (SELECT id FROM expected_news_visibility EXCEPT SELECT id FROM public.news_articles)
  ) THEN RAISE EXCEPTION 'moderator news visibility changed'; END IF;
END $$;
SELECT set_config('request.jwt.claims', '{"role":"authenticated","user_role":"admin"}', true);
DO $$
BEGIN
  IF EXISTS (
    (SELECT id FROM public.news_articles EXCEPT SELECT id FROM expected_news_visibility)
    UNION ALL
    (SELECT id FROM expected_news_visibility EXCEPT SELECT id FROM public.news_articles)
  ) THEN RAISE EXCEPTION 'admin news visibility changed'; END IF;
END $$;
ROLLBACK;
