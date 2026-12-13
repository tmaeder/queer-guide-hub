-- Recovered verbatim from production history; applied by a separate session.
-- Persist explicit CMS category decisions so future imports and reconciliation preserve them.
CREATE OR REPLACE FUNCTION public.guard_venue_category_detail()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE categories text[];
BEGIN
  IF auth.uid() IS NOT NULL THEN
    -- Keep manual CMS edits protected on subsequent scheduled reconciliation runs.
    NEW.enrichment_status := jsonb_set(coalesce(NEW.enrichment_status,'{}'::jsonb),
      '{category_backfill}',coalesce(NEW.enrichment_status->'category_backfill','{}'::jsonb)
      || jsonb_build_object('from',OLD.category,'applied',NEW.category,'status','applied',
        'source','manual_category_edit','decided_at',now(),'decided_by',auth.uid()));
    RETURN NEW;
  END IF;
  IF NEW.verified_by IS NOT NULL
    OR NEW.category IS NULL OR OLD.category='cruising'
    OR coalesce(NEW.enrichment_status->'category_backfill' ? 'decided_at',false)
    OR EXISTS(SELECT 1 FROM public.entity_review_queue q WHERE q.entity_type='venue'
      AND q.entity_id=NEW.id AND q.field='category' AND q.status IN ('approved','rejected'))
  THEN RETURN NEW; END IF;
  SELECT array_agg(DISTINCT c) INTO categories
  FROM public.venue_sources s
  CROSS JOIN LATERAL public.venue_source_category(s.source_slug,s.payload) c
  WHERE s.venue_id=NEW.id AND s.source_slug IN ('spartacus','lavenderatlas','osm') AND c IS NOT NULL;
  IF cardinality(categories)=1 AND categories[1] NOT IN ('sauna','cruising')
    AND NEW.category IS DISTINCT FROM categories[1] THEN
    NEW.enrichment_status := jsonb_set(coalesce(NEW.enrichment_status,'{}'::jsonb),
      '{category_write_guard}',jsonb_build_object('requested',NEW.category,
        'kept',categories[1],'source','provider_detail_v1','checked_at',now()));
    NEW.category := categories[1];
  END IF;
  RETURN NEW;
END;
$$;
