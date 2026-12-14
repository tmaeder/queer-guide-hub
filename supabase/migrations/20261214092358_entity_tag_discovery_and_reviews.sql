CREATE OR REPLACE FUNCTION public.run_tag_assignment_reconcile()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_automation_id uuid;
  v_run_id        bigint;
  v_enabled       boolean;
  v_started_at    timestamptz := now();
  v_added         int := 0;
  v_tmp           int := 0;
  v_usage_changed int := 0;
BEGIN
  SELECT id, enabled INTO v_automation_id, v_enabled
  FROM public.admin_automations WHERE slug = 'tag_assignment_reconcile';

  INSERT INTO public.admin_automation_runs
    (automation_id, automation_slug, started_at, status, items_examined, items_changed)
  VALUES (v_automation_id, 'tag_assignment_reconcile', v_started_at, 'success', 0, 0)
  RETURNING id INTO v_run_id;

  IF v_enabled IS DISTINCT FROM true THEN
    UPDATE public.admin_automation_runs
      SET finished_at=now(), summary=jsonb_build_object('skipped',true,'reason','paused') WHERE id=v_run_id;
    UPDATE public.admin_automations SET last_run_at=v_started_at, last_run_status='paused' WHERE id=v_automation_id;
    RETURN jsonb_build_object('skipped',true,'reason','paused');
  END IF;

  -- Canonical lookup: free-text key -> tag_id, preferring name > slug > alias.
  -- Aliases are trusted ONLY when review_status='approved'. An 'auto' alias is a
  -- machine-imported foreign-language label; treating it as an English tagging
  -- rule is what tagged 2,609 'culture' articles as Crops.
  CREATE TEMP TABLE _canon ON COMMIT DROP AS
  SELECT DISTINCT ON (k) k, tag_id FROM (
    SELECT lower(name) AS k, id AS tag_id, 1 AS pri FROM public.unified_tags
      WHERE status='active' AND merged_into_id IS NULL
    UNION ALL
    SELECT lower(slug), id, 2 FROM public.unified_tags
      WHERE status='active' AND merged_into_id IS NULL
    UNION ALL
    SELECT lower(alias_name), canonical_tag_id, 3 FROM public.tag_aliases a
      JOIN public.unified_tags t ON t.id=a.canonical_tag_id
      WHERE t.status='active' AND t.merged_into_id IS NULL
        AND a.review_status = 'approved'
  ) s
  WHERE k IS NOT NULL AND k <> ''
  -- tag_id is a TIEBREAKER, not a preference: 21 keys resolve to two different
  -- tags at the SAME priority because two active tags share a name -- 'pride' is
  -- both news-pride and occ-pride, 'violence' is news-violence and violence,
  -- 'restaurant' is restaurant and restaurant-venue, plus the mat-<x>/<x>
  -- material pairs. Without a tiebreaker DISTINCT ON picks arbitrarily, so this
  -- function flip-flopped between the twins on consecutive nightly runs and
  -- assigned the same articles to BOTH over time (news-pride 1,281 /
  -- occ-pride 1,114 for the 998 articles tagged 'pride'). Deterministic now;
  -- de-duplicating the twin tags themselves is a job for the dedup engine.
  ORDER BY k, pri, tag_id;
  CREATE INDEX ON _canon (k);

  -- Directory slugs resolve through the shared contract, not ambiguous names.
  INSERT INTO public.unified_tag_assignments (tag_id,entity_id,entity_type)
  SELECT DISTINCT t.id,v.id,'venue' FROM public.venues v
  CROSS JOIN LATERAL unnest(v.tags) tag
  JOIN public.unified_tags t ON t.id=public.resolve_entity_tag(tag)
  WHERE NOT EXISTS (SELECT 1 FROM public.tag_suggestions q WHERE q.entity_id=v.id
    AND q.entity_type IN ('venue','venues') AND q.tag_id=t.id AND q.status='rejected')
  ON CONFLICT(tag_id,entity_id,entity_type) DO NOTHING;
  GET DIAGNOSTICS v_tmp = ROW_COUNT; v_added := v_added + v_tmp;

  -- news_articles
  INSERT INTO public.unified_tag_assignments (tag_id, entity_id, entity_type)
  SELECT DISTINCT c.tag_id, n.id, 'news'
  FROM public.news_articles n
  CROSS JOIN LATERAL unnest(n.tags) AS tag
  JOIN _canon c ON c.k = lower(trim(tag))
  WHERE n.tags IS NOT NULL AND trim(tag) <> ''
  ON CONFLICT (tag_id, entity_id, entity_type) DO NOTHING;
  GET DIAGNOSTICS v_tmp = ROW_COUNT; v_added := v_added + v_tmp;

  -- community_groups
  INSERT INTO public.unified_tag_assignments (tag_id, entity_id, entity_type)
  SELECT DISTINCT c.tag_id, g.id, 'community_group'
  FROM public.community_groups g
  CROSS JOIN LATERAL unnest(g.tags) AS tag
  JOIN _canon c ON c.k = lower(trim(tag))
  WHERE g.tags IS NOT NULL AND trim(tag) <> ''
  ON CONFLICT (tag_id, entity_id, entity_type) DO NOTHING;
  GET DIAGNOSTICS v_tmp = ROW_COUNT; v_added := v_added + v_tmp;

  -- Recompute real usage_count from content assignments (exclude tag-to-tag links).
  WITH counts AS (
    SELECT tag_id, count(*) AS n
    FROM public.unified_tag_assignments
    WHERE entity_type <> 'tag'
    GROUP BY tag_id
  )
  UPDATE public.unified_tags t
    SET usage_count = coalesce(c.n, 0)
  FROM (
    SELECT t2.id, c2.n FROM public.unified_tags t2
    LEFT JOIN counts c2 ON c2.tag_id = t2.id
  ) c
  WHERE t.id = c.id AND t.usage_count IS DISTINCT FROM coalesce(c.n, 0);
  GET DIAGNOSTICS v_usage_changed = ROW_COUNT;

  UPDATE public.admin_automation_runs
    SET finished_at=now(), items_changed=v_added,
        summary=jsonb_build_object('assignments_added',v_added,'usage_recomputed',v_usage_changed)
    WHERE id=v_run_id;
  UPDATE public.admin_automations SET last_run_at=v_started_at, last_run_status='success' WHERE id=v_automation_id;
  RETURN jsonb_build_object('assignments_added',v_added,'usage_recomputed',v_usage_changed);
EXCEPTION WHEN OTHERS THEN
  UPDATE public.admin_automation_runs SET finished_at=now(), status='error', error=SQLERRM WHERE id=v_run_id;
  UPDATE public.admin_automations SET last_run_at=v_started_at, last_run_status='error' WHERE id=v_automation_id;
  RAISE;
END; $function$;

CREATE OR REPLACE FUNCTION public.get_tag_linked_content(p_tag_id uuid, p_tag_name text, p_tag_slug text, p_limit integer DEFAULT 20)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  result JSONB;
BEGIN
  SELECT jsonb_build_object(
    'venues', COALESCE((
      SELECT jsonb_agg(row_to_json(v_row))
      FROM (
        SELECT v.id, v.name, v.city, v.country, v.category,
               v.images[1] AS image_url, v.foursquare_rating, v.address, v.slug
        FROM unified_tag_assignments uta
        JOIN venues v ON v.id = uta.entity_id
        WHERE uta.tag_id = p_tag_id
          AND uta.entity_type IN ('venue', 'venues')
        ORDER BY v.is_featured DESC NULLS LAST, v.foursquare_rating DESC NULLS LAST
        LIMIT p_limit
      ) v_row
    ), '[]'::jsonb),

    'events', COALESCE((
      SELECT jsonb_agg(row_to_json(e_row))
      FROM (
        SELECT e.id, e.title, e.start_date, e.end_date, e.city,
               e.country, e.images[1] AS image_url, e.event_type, e.slug,
               ev.name AS venue_name
        FROM unified_tag_assignments uta
        JOIN events e ON e.id = uta.entity_id
        LEFT JOIN venues ev ON ev.id = e.venue_id
        WHERE uta.tag_id = p_tag_id
          AND uta.entity_type IN ('event', 'events')
          AND e.status = 'active' AND e.duplicate_of_id IS NULL
        ORDER BY (coalesce(e.end_date, e.start_date) >= now()) DESC, CASE WHEN coalesce(e.end_date, e.start_date) >= now() THEN e.start_date END ASC NULLS LAST, e.start_date DESC NULLS LAST
        LIMIT p_limit
      ) e_row
    ), '[]'::jsonb),

    'news', COALESCE((
      SELECT jsonb_agg(row_to_json(n_row))
      FROM (
        SELECT na.id, na.title, na.published_at, na.image_url,
               na.excerpt, na.url,
               CASE WHEN ns.name IS NOT NULL
                 THEN jsonb_build_object('name', ns.name)
                 ELSE NULL
               END AS news_sources
        FROM unified_tag_assignments uta
        JOIN news_articles na ON na.id = uta.entity_id
        LEFT JOIN news_sources ns ON ns.id = na.source_id
        WHERE uta.tag_id = p_tag_id
          AND uta.entity_type IN ('news_article', 'news')
        ORDER BY na.is_featured DESC NULLS LAST, na.published_at DESC NULLS LAST
        LIMIT p_limit
      ) n_row
    ), '[]'::jsonb),

    'personalities', COALESCE((
      SELECT jsonb_agg(row_to_json(p_row))
      FROM (
        SELECT p.id, p.name, p.profession, p.nationality,
               p.image_url, p.birth_date, p.death_date, p.slug
        FROM personalities p
        WHERE p.visibility = 'public'
          AND (
            p_tag_name = ANY(p.tags)
            OR p_tag_slug = ANY(p.tags)
            OR lower(p_tag_name) = ANY(SELECT lower(unnest(p.tags)))
          )
        ORDER BY p.is_featured DESC NULLS LAST, p.view_count DESC NULLS LAST
        LIMIT p_limit
      ) p_row
    ), '[]'::jsonb),

    'marketplace', COALESCE((
      SELECT jsonb_agg(row_to_json(m_row))
      FROM (
        SELECT m.id, m.title, m.brand, m.business_name, m.category,
               m.department, m.price, m.price_usd, m.currency,
               coalesce(mia.optimized_url,mia.thumbnail_url,mia.url) AS image_url, m.slug
        FROM unified_tag_assignments uta
        JOIN marketplace_listings m ON m.id = uta.entity_id
        JOIN image_assets mia ON mia.id = m.overview_image_asset_id
        WHERE uta.tag_id = p_tag_id
          AND uta.entity_type IN ('marketplace_listing', 'marketplace')
          AND COALESCE(m.status, 'active') = 'active'
          AND m.overview_eligible
          -- Tag pages are UN-GATED (no 18+ opt-in exists here): the Shop rail
          -- must never surface adult/explicit listings to anon readers —
          -- load-bearing now that concept auto-tagging multiplies rail content.
          AND COALESCE(m.content_rating, 'sfw') IN ('sfw', 'suggestive')
        ORDER BY m.featured DESC NULLS LAST, m.boutique_score DESC NULLS LAST
        LIMIT p_limit
      ) m_row
    ), '[]'::jsonb),

    'queer_villages', COALESCE((
      SELECT jsonb_agg(row_to_json(qv_row))
      FROM (
        SELECT qv.id, qv.name, qv.slug,
               COALESCE(qv.image_url, qv.images[1]) AS image_url,
               ci.name AS city, co.name AS country
        FROM queer_villages qv
        LEFT JOIN cities ci ON ci.id = qv.city_id
        LEFT JOIN countries co ON co.id = qv.country_id
        WHERE p_tag_slug = ANY(qv.tags)
           OR p_tag_name = ANY(qv.tags)
           OR lower(p_tag_name) = ANY(SELECT lower(unnest(qv.tags)))
        ORDER BY qv.featured DESC NULLS LAST
        LIMIT p_limit
      ) qv_row
    ), '[]'::jsonb),

    'organizations', COALESCE((
      SELECT jsonb_agg(row_to_json(o_row)) FROM (
        SELECT o.id,o.name,o.slug,o.description,o.logo_url,o.roles
        FROM public.organizations o
        WHERE o.status='active' AND o.duplicate_of_id IS NULL
          AND (o.safety_gated IS NOT TRUE OR auth.uid() IS NOT NULL)
          AND EXISTS (SELECT 1 FROM public.unified_tag_assignments a
            WHERE a.tag_id=p_tag_id AND a.entity_id=o.id AND a.entity_type='organization')
        ORDER BY o.completeness_score DESC NULLS LAST,o.name LIMIT greatest(0,least(p_limit,100))
      ) o_row
    ), '[]'::jsonb),

    'groups', COALESCE((
      SELECT jsonb_agg(row_to_json(g_row))
      FROM (
        SELECT cg.id, cg.name, cg.description, cg.image_url AS avatar_url,
               cg.member_count,
               CASE WHEN cg.is_private THEN 'private' ELSE 'public' END AS privacy
        FROM unified_tag_assignments uta
        JOIN community_groups cg ON cg.id = uta.entity_id
        WHERE uta.tag_id = p_tag_id
          AND uta.entity_type IN ('community_group', 'group')
        ORDER BY cg.member_count DESC NULLS LAST
        LIMIT p_limit
      ) g_row
    ), '[]'::jsonb)
  ) INTO result;

  RETURN result;
END;
$function$;

CREATE OR REPLACE FUNCTION api_private.approve_tag_suggestions(p_suggestion_ids uuid[], p_reviewer_id uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  approved_count INTEGER := 0;
  suggestion RECORD;
  v_blocked   INTEGER;
BEGIN
  IF NOT has_role_jwt('admin'::app_role) THEN
    RAISE EXCEPTION 'unauthorized' USING ERRCODE = '42501';
  END IF;

  -- A tag is not a taggable entity. Refuse loudly rather than writing a row that
  -- looks like an approval and is really a corrupted usage count.
  SELECT count(*) INTO v_blocked
  FROM public.tag_suggestions
  WHERE id = ANY(p_suggestion_ids)
    AND status = 'pending'
    AND entity_type = 'tag';

  IF v_blocked > 0 THEN
    RAISE EXCEPTION
      'cannot approve % tag-on-tag suggestion(s): approving assigns a tag to an entity, and these name a TAG as the entity. A near-duplicate warning is resolved by MERGING the two tags, or by rejecting it to dismiss the warning.',
      v_blocked
      USING ERRCODE = '22023';
  END IF;

  FOR suggestion IN
    SELECT id, entity_id, entity_type, tag_id, metadata
    FROM public.tag_suggestions
    WHERE id = ANY(p_suggestion_ids) AND status = 'pending' AND tag_id IS NOT NULL
  LOOP
    INSERT INTO public.unified_tag_assignments (tag_id, entity_id, entity_type)
    VALUES (suggestion.tag_id, suggestion.entity_id, suggestion.entity_type)
    ON CONFLICT (tag_id, entity_id, entity_type) DO NOTHING;

    UPDATE public.tag_suggestions
    SET status = CASE WHEN p_reviewer_id IS NULL THEN 'auto_approved' ELSE 'approved' END,
        reviewed_by = p_reviewer_id,
        reviewed_at = now()
    WHERE id = suggestion.id;


    IF suggestion.entity_type IN ('event','venue','organization') THEN
      IF NOT EXISTS(SELECT 1 FROM public.unified_tags t WHERE t.id=suggestion.tag_id AND t.status='active' AND t.merged_into_id IS NULL AND t.entity_kind::text IN ('concept','descriptor')) THEN
        RAISE EXCEPTION 'assignment requires active canonical tag';
      END IF;
      UPDATE public.unified_tag_assignments SET assignment_source='manual',
        reviewed_at=now(),evidence=suggestion.metadata,
        assignment_context=suggestion.metadata->>'context'
      WHERE tag_id=suggestion.tag_id AND entity_id=suggestion.entity_id AND entity_type=suggestion.entity_type;
      UPDATE public.tag_suggestions SET status='approved',reviewed_by=auth.uid(),reviewed_at=now()
        WHERE id=suggestion.id;
      IF suggestion.entity_type='event' THEN
        UPDATE public.events SET tags=coalesce(tags,'{}')||ARRAY[(SELECT slug FROM public.unified_tags WHERE id=suggestion.tag_id)]
          WHERE id=suggestion.entity_id;
      ELSIF suggestion.entity_type='venue' THEN
        UPDATE public.venues SET tags=coalesce(tags,'{}')||ARRAY[(SELECT slug FROM public.unified_tags WHERE id=suggestion.tag_id)]
          WHERE id=suggestion.entity_id;
      ELSE
        UPDATE public.organizations SET tags=coalesce(tags,'{}')||ARRAY[(SELECT slug FROM public.unified_tags WHERE id=suggestion.tag_id)]
          WHERE id=suggestion.entity_id;
      END IF;
    END IF;

    UPDATE public.unified_tags SET usage_count = (
      SELECT COUNT(*) FROM public.unified_tag_assignments WHERE tag_id = suggestion.tag_id
    ) WHERE id = suggestion.tag_id;

    approved_count := approved_count + 1;
  END LOOP;
  RETURN approved_count;
END;
$function$;

