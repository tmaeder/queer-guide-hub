-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261213202047 with no repo file — the signature of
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
-- Revisit actual name conflicts and typed records; source writes handle fresh evidence immediately.
CREATE OR REPLACE FUNCTION public.refresh_venue_primary_category_source()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE v public.venues%ROWTYPE; categories text[]; sources text[]; citations jsonb; decision jsonb;
BEGIN
  IF NEW.payload->'normalized'->>'entityType'='event' THEN RETURN NEW; END IF;
  SELECT * INTO v FROM public.venues WHERE id=NEW.venue_id;
  IF NOT FOUND OR v.duplicate_of_id IS NOT NULL OR v.closed_at IS NOT NULL OR v.review_status='archived'
    OR v.verified_by IS NOT NULL
    OR (coalesce(v.enrichment_status->'category_backfill' ? 'decided_at',false)
      AND coalesce(v.enrichment_status->'category_backfill'->>'decided_by','human')<>'internal')
    OR EXISTS(SELECT 1 FROM public.entity_review_queue q WHERE q.entity_type='venue'
      AND q.entity_id=v.id AND q.field='category' AND q.status IN ('approved','rejected'))
  THEN RETURN NEW; END IF;
  SELECT array_agg(DISTINCT c) FILTER(WHERE c IS NOT NULL),
    array_agg(DISTINCT s.source_slug ORDER BY s.source_slug),
    jsonb_agg(jsonb_build_object('source',s.source_slug,'url',s.source_url,'category',c,'payload_hash',s.payload_hash)
      ORDER BY s.source_slug,s.source_url,s.payload_hash)
  INTO categories,sources,citations
  FROM public.venue_sources s CROSS JOIN LATERAL public.venue_source_category(s.source_slug,s.payload) c
  WHERE s.venue_id=v.id AND public.venue_category_source_matches(v.country,v.latitude,v.longitude,s.payload);
  decision:=public.resolve_venue_primary_category(v.name,v.category,categories,sources);
  IF decision->>'category' IS NOT NULL AND decision->>'category'<>'cruising'
    AND decision->>'category'<>v.category THEN
    UPDATE public.venues target SET category=decision->>'category',
      enrichment_status=jsonb_set(coalesce(target.enrichment_status,'{}'::jsonb),'{category_reconcile}',
        jsonb_build_object('from',v.category,'to',decision->>'category','suggested',decision->>'category',
          'source','primary_category_v2','basis',decision->>'basis','status','applied',
          'citations',citations,'checked_at',now()))
    WHERE target.id=v.id AND target.category=v.category;
    UPDATE public.entity_review_queue q SET status='superseded'
    WHERE q.entity_type='venue' AND q.entity_id=v.id AND q.field='category' AND q.status='open';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.refresh_venue_primary_category_source() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER refresh_venue_primary_category_source
AFTER INSERT OR UPDATE OF payload,payload_hash,source_slug,venue_id ON public.venue_sources
FOR EACH ROW EXECUTE FUNCTION public.refresh_venue_primary_category_source();

CREATE OR REPLACE FUNCTION public.resolve_venue_primary_category(p_name text,p_current text,p_categories text[],p_sources text[])
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE named text:=public.venue_explicit_name_category(p_name); target text; basis text;
BEGIN
  IF p_current='toilet' OR p_sources=ARRAY['refuge-restrooms'] THEN
    RETURN jsonb_build_object('category',p_current,'basis','restroom_entity');
  END IF;
  IF cardinality(p_categories)=1 THEN
    target:=p_categories[1]; basis:='provider_type';
    -- Generic bar buckets cannot overturn the more specific physical type in its name.
    IF target='bar' AND named IN ('club','sauna','gym','hotel') THEN target:=named; basis:='explicit_subtype'; END IF;
  ELSIF cardinality(p_categories)>1 THEN
    IF named=ANY(p_categories) THEN target:=named; basis:='name_and_provider';
    ELSE RETURN jsonb_build_object('category',NULL,'basis','provider_conflict'); END IF;
  ELSIF named IS NOT NULL AND p_current IN ('bar','cafe','restaurant','other','cruising','club') THEN
    IF named='sauna' AND lower(p_name) ~ '\mbathhouse\M' AND lower(p_name) !~ '\msauna\M' THEN
      RETURN jsonb_build_object('category',NULL,'basis','ambiguous_historic_name');
    END IF;
    target:=named; basis:='explicit_name';
  END IF;
  RETURN jsonb_build_object('category',target,'basis',coalesce(basis,'no_signal'));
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
      AND ((public.venue_explicit_name_category(v.name) IS NOT NULL
            AND public.venue_explicit_name_category(v.name)<>v.category)
        OR (v.name ~* '\mclub\M' AND v.category IN ('bar','restaurant','other','outdoor','community_center'))
        OR v.enrichment_status->'category_reconcile'->>'status'='review'
        OR v.category='other'
        OR EXISTS(SELECT 1 FROM public.venue_sources s WHERE s.venue_id=v.id AND s.source_slug='outxout'))
  ), signals AS MATERIALIZED (
    SELECT s.venue_id,s.source_slug,s.source_url,s.payload_hash,
      public.venue_source_category(s.source_slug,s.payload) category
    FROM public.venue_sources s JOIN eligible scope ON scope.id=s.venue_id JOIN public.venues v ON v.id=s.venue_id
    WHERE v.duplicate_of_id IS NULL AND v.closed_at IS NULL AND v.review_status IS DISTINCT FROM 'archived'
      AND public.venue_category_source_matches(v.country,v.latitude,v.longitude,s.payload)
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
