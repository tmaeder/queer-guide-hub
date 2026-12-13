-- Recovered verbatim from production history; applied by a separate session.
-- Avoid planning a SQL CTE for every source record during reconciliation.
CREATE OR REPLACE FUNCTION public.venue_source_category(p_source text,p_payload jsonb)
RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE
  m jsonb := p_payload->'normalized'->'metadata';
  token text;
BEGIN
  IF p_payload->'normalized'->>'entityType'='event' THEN RETURN NULL; END IF;
  CASE p_source
    WHEN 'spartacus' THEN
      token := 'spartacus:' || coalesce(
        nullif(regexp_replace(lower(m->>'category_label'),'[^a-z]','','g'),''),
        CASE WHEN m->>'vertical'='saunas' AND m->>'marker'='sauna' THEN 'saunas' END);
    WHEN 'lavenderatlas' THEN
      IF jsonb_typeof(m->'source_categories')='array' THEN
        IF jsonb_array_length(m->'source_categories')=1 THEN
          token := 'lavenderatlas:' || (m->'source_categories'->>0);
        END IF;
      END IF;
    WHEN 'osm' THEN
      token := 'osm:' || coalesce(m->>'osm_amenity',m->'osm_tags'->>'amenity');
    ELSE RETURN NULL;
  END CASE;
  RETURN CASE token
    WHEN 'spartacus:bars' THEN 'bar'
    WHEN 'spartacus:danceclubs' THEN 'club'
    WHEN 'spartacus:cafes' THEN 'cafe'
    WHEN 'spartacus:restaurants' THEN 'restaurant'
    WHEN 'spartacus:saunas' THEN 'sauna'
    WHEN 'spartacus:mensclubs' THEN 'cruising'
    WHEN 'spartacus:sexshopsbluemovies' THEN 'shop'
    WHEN 'spartacus:leatherfetishshops' THEN 'shop'
    WHEN 'spartacus:fashionshops' THEN 'shop'
    WHEN 'spartacus:bookshops' THEN 'shop'
    WHEN 'spartacus:lifestyleshops' THEN 'shop'
    WHEN 'spartacus:condomshops' THEN 'shop'
    WHEN 'spartacus:bodybeautyshops' THEN 'shop'
    WHEN 'spartacus:tattoopiercing' THEN 'salon'
    WHEN 'spartacus:guesthousesresorts' THEN 'hotel'
    WHEN 'lavenderatlas:bars' THEN 'bar'
    WHEN 'lavenderatlas:clubs-parties' THEN 'club'
    WHEN 'lavenderatlas:cafes' THEN 'cafe'
    WHEN 'lavenderatlas:restaurants' THEN 'restaurant'
    WHEN 'lavenderatlas:saunas' THEN 'sauna'
    WHEN 'lavenderatlas:cruising-fetish' THEN 'cruising'
    WHEN 'lavenderatlas:shops' THEN 'shop'
    WHEN 'lavenderatlas:sex-shops' THEN 'shop'
    WHEN 'lavenderatlas:hotels-resorts' THEN 'hotel'
    WHEN 'lavenderatlas:gyms' THEN 'gym'
    WHEN 'lavenderatlas:beaches' THEN 'outdoor'
    WHEN 'osm:bar' THEN 'bar'
    WHEN 'osm:pub' THEN 'bar'
    WHEN 'osm:nightclub' THEN 'club'
    WHEN 'osm:cafe' THEN 'cafe'
    WHEN 'osm:restaurant' THEN 'restaurant'
    WHEN 'osm:theatre' THEN 'theater'
    WHEN 'osm:cinema' THEN 'theater'
    WHEN 'osm:community_centre' THEN 'community_center'
    WHEN 'osm:toilets' THEN 'toilet'
    ELSE NULL END;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_venue_category_detail()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE categories text[];
BEGIN
  -- Signed-in edits and completed reviews retain control over the primary function.
  IF auth.uid() IS NOT NULL OR NEW.verified_by IS NOT NULL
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
REVOKE ALL ON FUNCTION public.guard_venue_category_detail() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER guard_venue_category_detail BEFORE UPDATE OF category ON public.venues
FOR EACH ROW WHEN (OLD.category IS DISTINCT FROM NEW.category)
EXECUTE FUNCTION public.guard_venue_category_detail();
