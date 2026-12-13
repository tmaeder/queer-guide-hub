-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261213202529 with no repo file — the signature of
-- MCP `apply_migration`, which stamps a version and commits nothing. An applied
-- version with no file fails migration-versions on every PR in the repo and
-- makes `db push` refuse to run.
--
-- Reconstructed from `schema_migrations.statements`, which holds the PARSED
-- statements: trailing semicolons are stripped (re-added here) and any original
-- comment header is NOT recorded, so the reasoning that accompanied this
-- migration is lost. Verified by md5 against a server-computed digest.
--
-- Never re-run: `db push` matches on version and skips an applied one. The file
-- exists so history is complete and a rebuild from zero works.
-- Filter source identities after selecting the target venues, and decode each location once.
CREATE OR REPLACE FUNCTION public.venue_category_source_matches(p_country text,p_lat numeric,p_lng numeric,p_payload jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE c text; lat double precision; lng double precision; loc jsonb:=p_payload#>'{normalized,location}';
BEGIN
  c:=upper(coalesce(loc->>'countryCode',
    loc->>'country_code',loc->>'country'));
  IF c ~ '^[A-Z]{2}$' AND p_country ~ '^[A-Z]{2}$' AND c<>p_country THEN RETURN false; END IF;
  IF loc->>'lat' ~ '^-?[0-9]+([.][0-9]+)?$'
    AND loc->>'lng' ~ '^-?[0-9]+([.][0-9]+)?$' THEN
    lat:=(loc->>'lat')::double precision;
    lng:=(loc->>'lng')::double precision;
    IF p_lat IS NOT NULL AND p_lng IS NOT NULL AND lat BETWEEN -90 AND 90 AND lng BETWEEN -180 AND 180
      AND (lat<>0 OR lng<>0) AND (p_lat<>0 OR p_lng<>0)
      AND 111000*sqrt(power(lat-p_lat,2)+power((lng-p_lng)*cos(radians(p_lat::double precision)),2))>3000
    THEN RETURN false; END IF;
  END IF;
  RETURN true;
END;
$$;


CREATE OR REPLACE FUNCTION public.reconcile_venue_categories(p_batch integer DEFAULT 100,p_dry_run boolean DEFAULT true)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
  PERFORM public.assert_admin_or_internal();
  WITH eligible AS MATERIALIZED (
    SELECT v.id FROM public.venues v
    WHERE v.duplicate_of_id IS NULL AND v.closed_at IS NULL AND v.review_status IS DISTINCT FROM 'archived'
      AND ((v.name ~* '(sauna|bathhouse|badehaus|hotel|hostel|guest.?house|motel|gym|fitness|gimnasio|gimnásio|sportclub|night.?club|disco|dance club|cafe|café|caffè|coffee|kaffee|koffie|restaurant|ristorante|trattoria|bistro|steakhouse|pizzeria|grill|diner|bar|pub|tavern|taproom|kneipe|saloon)'
            AND public.venue_explicit_name_category(v.name) IS NOT NULL
            AND public.venue_explicit_name_category(v.name)<>v.category)
        OR (v.name ~* '\mclub\M' AND v.category IN ('bar','restaurant','other','outdoor','community_center'))
        OR v.enrichment_status->'category_reconcile'->>'status'='review'
        OR v.category='other'
        OR EXISTS(SELECT 1 FROM public.venue_sources s WHERE s.venue_id=v.id AND s.source_slug='outxout'))
  ), source_records AS MATERIALIZED (
    SELECT s.venue_id,s.source_slug,s.source_url,s.payload_hash,s.payload,v.country,v.latitude,v.longitude
    FROM eligible scope JOIN public.venues v ON v.id=scope.id JOIN public.venue_sources s ON s.venue_id=scope.id
  ), signals AS MATERIALIZED (
    SELECT s.venue_id,s.source_slug,s.source_url,s.payload_hash,
      public.venue_source_category(s.source_slug,s.payload) category
    FROM source_records s
    WHERE public.venue_category_source_matches(s.country,s.latitude,s.longitude,s.payload)
  ), evidence AS (
    SELECT s.venue_id,array_agg(DISTINCT s.category ORDER BY s.category) FILTER(WHERE s.category IS NOT NULL) categories,
      array_agg(DISTINCT s.source_slug ORDER BY s.source_slug) source_slugs,
      jsonb_agg(jsonb_build_object('source',s.source_slug,'url',s.source_url,'category',s.category,
        'payload_hash',s.payload_hash) ORDER BY s.source_slug,s.source_url,s.payload_hash) citations
    FROM signals s GROUP BY s.venue_id
  ), resolved AS MATERIALIZED (
    SELECT v.id,v.name,v.category previous_category,coalesce(e.categories,ARRAY[]::text[]) categories,
      coalesce(e.citations,'[]'::jsonb) citations,
      public.resolve_venue_primary_category(v.name,v.category,e.categories,e.source_slugs) decision
    FROM public.venues v JOIN eligible scope ON scope.id=v.id LEFT JOIN evidence e ON e.venue_id=v.id
    WHERE v.duplicate_of_id IS NULL AND v.closed_at IS NULL AND v.review_status IS DISTINCT FROM 'archived'
      AND v.verified_by IS NULL
      AND NOT (coalesce(v.enrichment_status->'category_backfill' ? 'decided_at',false)
        AND coalesce(v.enrichment_status->'category_backfill'->>'decided_by','human')<>'internal')
      AND NOT EXISTS(SELECT 1 FROM public.entity_review_queue q WHERE q.entity_type='venue'
        AND q.entity_id=v.id AND q.field='category' AND q.status IN ('approved','rejected'))
  ), candidates AS MATERIALIZED (
    SELECT r.*,
      coalesce(r.decision->>'category',(SELECT c FROM unnest(r.categories) c WHERE c<>r.previous_category ORDER BY c LIMIT 1)) proposed,
      (r.decision->>'category' IS NOT NULL AND r.decision->>'category'<>'cruising') can_apply,
      md5(r.previous_category||r.name||r.citations::text||r.decision::text||'primary_v2') fingerprint
    FROM resolved r JOIN public.venues v ON v.id=r.id
    WHERE ((r.decision->>'category' IS NOT NULL AND r.decision->>'category'<>r.previous_category)
      OR r.decision->>'basis'='provider_conflict')
      AND v.enrichment_status->'category_reconcile'->>'fingerprint' IS DISTINCT FROM
        md5(r.previous_category||r.name||r.citations::text||r.decision::text||'primary_v2')
    ORDER BY r.id LIMIT greatest(1,least(coalesce(p_batch,100),200))
  ), decisions AS MATERIALIZED (
    SELECT c.*,jsonb_build_object('from',c.previous_category,'suggested',c.proposed,
      'alternatives',to_jsonb(c.categories),'citations',c.citations,'basis',c.decision->>'basis',
      'fingerprint',c.fingerprint,'source','primary_category_v2','checked_at',now()) evidence FROM candidates c
  ), applied AS (
    UPDATE public.venues v SET category=d.proposed,
      enrichment_status=jsonb_set(coalesce(v.enrichment_status,'{}'::jsonb),'{category_reconcile}',
        d.evidence||jsonb_build_object('status','applied','to',d.proposed))
    FROM decisions d WHERE d.can_apply AND NOT coalesce(p_dry_run,true)
      AND v.id=d.id AND v.category=d.previous_category RETURNING v.id
  ), queued AS (
    INSERT INTO public.entity_review_queue(entity_type,entity_id,field,proposed_value,citations,confidence,model,status)
    SELECT 'venue',d.id,'category',jsonb_build_object('value',d.proposed),d.evidence,
      0.65,'primary-category-v2','open' FROM decisions d WHERE NOT d.can_apply AND NOT coalesce(p_dry_run,true)
    ON CONFLICT DO NOTHING RETURNING entity_id
  ), flagged AS (
    UPDATE public.venues v SET needs_attention=true,
      enrichment_status=jsonb_set(coalesce(v.enrichment_status,'{}'::jsonb),'{category_reconcile}',
        d.evidence||jsonb_build_object('status','review'))
    FROM decisions d WHERE NOT d.can_apply AND NOT coalesce(p_dry_run,true)
      AND v.id=d.id AND v.category=d.previous_category RETURNING v.id
  ), superseded AS (
    UPDATE public.entity_review_queue q SET status='superseded' FROM applied a
    WHERE q.entity_type='venue' AND q.entity_id=a.id AND q.field='category' AND q.status='open' RETURNING q.id
  )
  SELECT jsonb_build_object('applied',CASE WHEN coalesce(p_dry_run,true)
    THEN (SELECT count(*) FROM decisions WHERE can_apply) ELSE (SELECT count(*) FROM applied) END,
    'review',CASE WHEN coalesce(p_dry_run,true) THEN (SELECT count(*) FROM decisions WHERE NOT can_apply)
    ELSE (SELECT count(*) FROM flagged) END,'dry_run',coalesce(p_dry_run,true)) INTO result;
  RETURN result;
END;
$$;

;
