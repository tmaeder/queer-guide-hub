SET LOCAL lock_timeout = '5s';
DO $attach$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['competition_editions', 'competition_entrants', 'competition_episodes', 'competition_episode_results', 'cultural_nodes', 'cultural_sources', 'cultural_variants', 'cultural_claims', 'cultural_edges', 'cultural_assignments', 'news_sources'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_content_revision ON public.%I', table_name);
    EXECUTE format('CREATE TRIGGER trg_content_revision AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.log_content_revision()', table_name);
  END LOOP;
END $attach$;

-- Source polling counters are operational bookkeeping, not editorial changes.
UPDATE public.content_versioned_tables SET ignore_columns = ignore_columns || ARRAY[
  'last_fetched_at', 'last_successful_fetch', 'last_error', 'articles_fetched',
  'consecutive_failures', 'backoff_until', 'auto_paused', 'auto_paused_reason',
  'reliability_score', 'avg_articles_per_fetch', 'consecutive_empty_fetches',
  'auto_unpause_attempts', 'episode_count'
] WHERE registry_key = 'news_sources';

UPDATE public.content_versioned_tables SET enabled = true
WHERE registry_key = ANY(ARRAY['competition_editions', 'competition_entrants', 'competition_episodes', 'competition_episode_results', 'cultural_nodes', 'cultural_sources', 'cultural_variants', 'cultural_claims', 'cultural_edges', 'cultural_assignments', 'news_sources']);

DO $verify$
BEGIN
  IF EXISTS (SELECT 1 FROM public.content_versioned_tables c WHERE c.registry_key IN ('competition_editions','competition_entrants','competition_episodes','competition_episode_results','cultural_nodes','cultural_sources','cultural_variants','cultural_claims','cultural_edges','cultural_assignments','news_sources') AND (NOT c.enabled OR NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.' || c.table_name) AND t.tgname = 'trg_content_revision'))) THEN
    RAISE EXCEPTION 'Reference content revision capture not attached';
  END IF;
END $verify$;
