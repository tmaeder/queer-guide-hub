-- Recovered verbatim from production history; applied by a separate session.
-- Reconcile in sets: one venue UPDATE per disposition, not one statement per venue.
CREATE OR REPLACE FUNCTION public.reconcile_venue_categories(p_batch integer DEFAULT 100,p_dry_run boolean DEFAULT true)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE result jsonb;
BEGIN
  PERFORM public.assert_admin_or_internal();
WITH signals AS MATERIALIZED (SELECT s.venue_id, s.source_slug, s.source_url, s.payload_hash,
             coalesce(s.payload->'normalized'->'metadata'->'category_label',
               s.payload->'normalized'->'metadata'->'source_categories',
               s.payload->'normalized'->'metadata'->'osm_amenity') AS detail,
             public.venue_source_category(s.source_slug,s.payload) AS category
      FROM public.venue_sources s
      WHERE s.source_slug IN ('spartacus','lavenderatlas','osm')
    ), evidence AS (
      SELECT s.venue_id, array_agg(DISTINCT s.category ORDER BY s.category) AS categories,
             jsonb_agg(jsonb_build_object('source',s.source_slug,'url',s.source_url,
               'category',s.category,'detail',s.detail,'payload_hash',s.payload_hash)
               ORDER BY s.source_slug,s.source_url,s.payload_hash) AS citations
      FROM signals s WHERE s.category IS NOT NULL GROUP BY s.venue_id
    )
    , candidates AS MATERIALIZED (
    SELECT v.id,v.name,v.category AS previous_category,e.categories,e.citations,
           (SELECT c FROM unnest(e.categories) c WHERE c <> v.category ORDER BY c LIMIT 1) AS proposed,
           (cardinality(e.categories)=1 AND e.categories[1] NOT IN ('sauna','cruising')
             AND v.category <> 'cruising') AS can_apply
    FROM evidence e JOIN public.venues v ON v.id=e.venue_id
    WHERE v.duplicate_of_id IS NULL AND v.closed_at IS NULL
      AND v.review_status IS DISTINCT FROM 'archived'
      AND (cardinality(e.categories)>1 OR e.categories[1] <> v.category)
      AND v.verified_by IS NULL
      AND NOT coalesce(v.enrichment_status->'category_backfill' ? 'decided_at', false)
      AND NOT EXISTS (SELECT 1 FROM public.entity_review_queue q
        WHERE q.entity_type='venue' AND q.entity_id=v.id AND q.field='category'
          AND q.status IN ('approved','rejected'))
      AND v.enrichment_status->'category_reconcile'->>'fingerprint' IS DISTINCT FROM
        md5(v.category || e.citations::text)
    ORDER BY v.id
    LIMIT greatest(1,least(coalesce(p_batch,100),200))
    )
    , decisions AS MATERIALIZED (
      SELECT c.*,jsonb_build_object('from',c.previous_category,'suggested',c.proposed,
        'alternatives',to_jsonb(c.categories),'citations',c.citations,
        'fingerprint',md5(c.previous_category || c.citations::text),
        'source','provider_detail_v1','checked_at',now()) AS evidence
      FROM candidates c
    ), applied AS (
      UPDATE public.venues v SET category=d.proposed,
        enrichment_status=jsonb_set(coalesce(v.enrichment_status,'{}'::jsonb),
          '{category_reconcile}',d.evidence || jsonb_build_object('status','applied','to',d.proposed))
      FROM decisions d WHERE d.can_apply AND NOT coalesce(p_dry_run,true)
        AND v.id=d.id AND v.category=d.previous_category
      RETURNING v.id
    ), queued AS (
      INSERT INTO public.entity_review_queue
        (entity_type,entity_id,field,proposed_value,citations,confidence,model,status)
      SELECT 'venue',d.id,'category',jsonb_build_object('value',d.proposed),
        d.evidence || jsonb_build_object('reason',CASE WHEN cardinality(d.categories)>1
          THEN 'Detailed providers disagree; choose primary venue function'
          ELSE 'Sensitive category transition requires individual review' END),
        0.75,'provider-detail-v1','open'
      FROM decisions d WHERE NOT d.can_apply AND NOT coalesce(p_dry_run,true)
      ON CONFLICT DO NOTHING RETURNING entity_id
    ), flagged AS (
      UPDATE public.venues v SET needs_attention=true,
        enrichment_status=jsonb_set(coalesce(v.enrichment_status,'{}'::jsonb),
          '{category_reconcile}',d.evidence || jsonb_build_object('status','review'))
      FROM decisions d WHERE NOT d.can_apply AND NOT coalesce(p_dry_run,true)
        AND v.id=d.id AND v.category=d.previous_category
      RETURNING v.id
    ), superseded AS (
      UPDATE public.entity_review_queue q SET status='superseded' FROM applied a
      WHERE q.entity_type='venue' AND q.entity_id=a.id AND q.field='category' AND q.status='open'
      RETURNING q.id
    )
    SELECT jsonb_build_object(
      'applied',CASE WHEN coalesce(p_dry_run,true) THEN (SELECT count(*) FROM decisions WHERE can_apply)
        ELSE (SELECT count(*) FROM applied) END,
      'review',CASE WHEN coalesce(p_dry_run,true) THEN (SELECT count(*) FROM decisions WHERE NOT can_apply)
        ELSE (SELECT count(*) FROM flagged) END,
      'dry_run',coalesce(p_dry_run,true)) INTO result;
  RETURN result;
END;
$$;
