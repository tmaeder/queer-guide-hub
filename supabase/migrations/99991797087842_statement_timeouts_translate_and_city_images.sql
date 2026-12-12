-- Two cron jobs that fail on a statement timeout before doing any work.
--
-- 1. marketplace_translate_titles (every 20 minutes) -> marketplace-translate.
--    Its load query is
--      status = 'active' and title_i18n->>'de' is null
--      and source_type = 'ohmyfantasy' order by id limit 250
--    and on 2026-12-12 it matches no row: all 4,560 active ohmyfantasy
--    listings already carry their German title in title_i18n.de. Proving that
--    meant reading every active listing through idx_marketplace_listings_boutique
--    (62k rows of a 249 MB table), past the 8s statement timeout: 70 timeouts in
--    the 24h before 07:30Z, 15 of the 16 cron calls in that window. A partial
--    index over exactly the untranslated rows, keyed by source, makes the
--    lookup an empty range read. Most active listings come from English shops
--    and never get a German title, so the index holds about 50k small entries.
--
-- 2. queer_image_backfill (hourly, city) -> queer-imagery-backfill ->
--    entities_due_for_queer_image('city', 30). The city branch ranked every
--    remaining city by EXISTS against venues and events. The planner's estimate
--    for enrichment_log is stale (4,286 rows against 17,764), so it expected
--    ~20,800 remaining cities instead of 1,439 and hashed every city_id in
--    venues (120k) and events (94k) instead of probing per city. Measured with
--    EXPLAIN ANALYZE on production: 98k buffers and 7.0s execution plus 0.57s
--    planning; 18 of 19 cron calls in 24h hit the timeout. The rewrite picks the
--    remaining cities first, then probes venues and events per city with a
--    LIMIT 1 lateral, which the planner cannot turn into a hash: 31k buffers and
--    3.3s on the same busy database. Rows, order and columns are unchanged. The
--    country, event and milestone branches are restated verbatim.
--
-- Neither job moves to the job runtime here.

do $idx$
declare
  v_attempt int := 0;
begin
  loop
    v_attempt := v_attempt + 1;
    begin
      set local lock_timeout = '2s';
      create index if not exists marketplace_listings_untranslated_de_idx
        on public.marketplace_listings (source_type, id)
        where status = 'active' and (title_i18n ->> 'de') is null;
      exit;
    exception when lock_not_available then
      if v_attempt >= 20 then
        raise exception 'could not lock marketplace_listings to build marketplace_listings_untranslated_de_idx in 20 attempts; re-run the deploy';
      end if;
      perform pg_sleep(2);
    end;
  end loop;
end
$idx$;

CREATE OR REPLACE FUNCTION public.entities_due_for_queer_image(p_entity_type text, p_limit integer DEFAULT 40)
 RETURNS TABLE(id uuid, name text, country_name text, capital text, current_image_url text, wiki_url text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF p_entity_type = 'city' THEN
    -- Remaining cities first, then one indexed probe per city. A plain EXISTS
    -- in ORDER BY lets the planner hash all of venues and events.
    RETURN QUERY
      WITH remaining AS MATERIALIZED (
        SELECT c.id, c.name, c.country_id, c.image_url, c.population
        FROM cities c
        WHERE c.duplicate_of_id IS NULL
          AND c.name IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM enrichment_log el
            WHERE el.step = 'queer_image_backfill'
              AND el.entity_type = 'city'
              AND el.entity_id = c.id
          )
      )
      SELECT r.id, r.name, co.name AS country_name, NULL::text AS capital, r.image_url, NULL::text
      FROM remaining r
      LEFT JOIN countries co ON co.id = r.country_id
      LEFT JOIN LATERAL (SELECT true AS has FROM venues v WHERE v.city_id = r.id LIMIT 1) hv ON true
      LEFT JOIN LATERAL (SELECT true AS has FROM events e WHERE e.city_id = r.id LIMIT 1) he ON true
      ORDER BY
        (hv.has IS NOT NULL) DESC,
        (he.has IS NOT NULL) DESC,
        r.population DESC NULLS LAST
      LIMIT GREATEST(1, LEAST(200, p_limit));

  ELSIF p_entity_type = 'country' THEN
    RETURN QUERY
      SELECT co.id, co.name, NULL::text AS country_name, co.capital, co.image_url, NULL::text
      FROM countries co
      WHERE co.duplicate_of_id IS NULL
        AND co.name IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM enrichment_log el
          WHERE el.step = 'queer_image_backfill'
            AND el.entity_type = 'country'
            AND el.entity_id = co.id
        )
      ORDER BY co.population DESC NULLS LAST
      LIMIT GREATEST(1, LEAST(200, p_limit));

  ELSIF p_entity_type = 'event' THEN
    RETURN;

  ELSIF p_entity_type = 'milestone' THEN
    RETURN QUERY
      SELECT m.id, m.title,
        COALESCE(ci.name, m.city_name, co.name, m.country_name) AS country_name,
        extract(year FROM m.date)::int::text AS capital,
        m.image_url,
        (
          SELECT src.url FROM jsonb_to_recordset(m.sources) AS src(label text, url text)
          WHERE src.url ~ 'wikipedia\.org/wiki/' AND src.url !~ 'Timeline|List_of'
          LIMIT 1
        ) AS wiki_url
      FROM milestones m
      LEFT JOIN countries co ON co.id = m.country_id
      LEFT JOIN cities ci ON ci.id = m.city_id
      WHERE m.status = 'published'
        AND m.duplicate_of_id IS NULL
        AND (m.image_url IS NULL OR m.image_url LIKE '%/og/%')
        AND COALESCE(m.image_metadata->>'curated','') <> 'rejected'
        AND COALESCE(m.category, '') <> 'persecution-destruction'
        AND m.impact <> 'negative'
        AND NOT EXISTS (
          SELECT 1 FROM enrichment_log el
          WHERE el.step = 'queer_image_backfill'
            AND el.entity_type = 'milestone'
            AND el.entity_id = m.id
        )
      ORDER BY m.significance DESC, m.date ASC
      LIMIT GREATEST(1, LEAST(200, p_limit));
  END IF;
END;
$function$;

-- CREATE OR REPLACE keeps the existing grants; restate the intended ones.
revoke all on function public.entities_due_for_queer_image(text, integer) from public, anon, authenticated;
grant execute on function public.entities_due_for_queer_image(text, integer) to service_role;

do $verify$
declare
  v_src text;
begin
  -- P1: the partial index exists with the predicate the load query implies.
  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public' and indexname = 'marketplace_listings_untranslated_de_idx'
      and indexdef ilike '%(source_type, id)%'
      and indexdef ilike '%status = ''active''%'
      and indexdef ilike '%title_i18n ->> ''de''%is null%'
  ) then
    raise exception 'P1 failed: marketplace_listings_untranslated_de_idx missing or has the wrong predicate';
  end if;

  -- P2: the city branch probes per city. A plain EXISTS in ORDER BY is the
  -- shape that hashed the whole of venues and events.
  v_src := regexp_replace(
    pg_get_functiondef('public.entities_due_for_queer_image(text,integer)'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');
  if position('LEFT JOIN LATERAL (SELECT true AS has FROM venues v WHERE v.city_id = r.id LIMIT 1)' in v_src) = 0
     or position('LEFT JOIN LATERAL (SELECT true AS has FROM events e WHERE e.city_id = r.id LIMIT 1)' in v_src) = 0
     or v_src ~* 'ORDER BY\s*\(\s*EXISTS' then
    raise exception 'P2 failed: entities_due_for_queer_image city branch is not the per-city probe';
  end if;

  -- P3: still callable only by service_role.
  if has_function_privilege('anon', 'public.entities_due_for_queer_image(text,integer)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.entities_due_for_queer_image(text,integer)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.entities_due_for_queer_image(text,integer)', 'EXECUTE') then
    raise exception 'P3 failed: entities_due_for_queer_image grants changed';
  end if;
end
$verify$;
