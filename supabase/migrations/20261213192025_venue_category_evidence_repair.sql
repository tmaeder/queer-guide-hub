-- Recovered verbatim from production migration history; applied by a separate session.
-- Detailed provider classifications outrank shared map icons and directory sections.
-- Reconcile every category, not just 'other'. Sensitive destinations and disagreements
-- go through the existing review inbox. Never overwrite an explicit review decision.
CREATE OR REPLACE FUNCTION public.venue_source_category(p_source text, p_payload jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  WITH metadata AS (
    SELECT p_payload->'normalized'->'metadata' AS m
  ), signal AS (
    SELECT CASE p_source
      WHEN 'spartacus' THEN 'spartacus:' || coalesce(
        nullif(regexp_replace(lower(m->>'category_label'), '[^a-z]', '', 'g'),''),
        CASE WHEN m->>'vertical'='saunas' AND m->>'marker'='sauna' THEN 'saunas' END)
      WHEN 'lavenderatlas' THEN CASE
        WHEN jsonb_typeof(m->'source_categories') = 'array'
         AND jsonb_array_length(CASE WHEN jsonb_typeof(m->'source_categories')='array'
           THEN m->'source_categories' ELSE '[]'::jsonb END) = 1
        THEN 'lavenderatlas:' || (m->'source_categories'->>0) END
      WHEN 'osm' THEN 'osm:' || coalesce(m->>'osm_amenity', m->'osm_tags'->>'amenity')
    END AS token FROM metadata
  )
  SELECT CASE WHEN p_payload->'normalized'->>'entityType'='event' THEN NULL ELSE CASE token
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
    ELSE NULL END END
  FROM signal;
$$;

CREATE OR REPLACE FUNCTION public.reconcile_venue_categories(p_batch integer DEFAULT 100, p_dry_run boolean DEFAULT true)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  r record;
  v_applied integer := 0;
  v_review integer := 0;
  v_fingerprint text;
  v_evidence jsonb;
BEGIN
  PERFORM public.assert_admin_or_internal();
  FOR r IN
    WITH signals AS MATERIALIZED (
      SELECT s.venue_id, s.source_slug, s.source_url, s.payload_hash,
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
  LOOP
    v_fingerprint := md5(r.previous_category || r.citations::text);
    v_evidence := jsonb_build_object('from',r.previous_category,'suggested',r.proposed,
      'alternatives',to_jsonb(r.categories),'citations',r.citations,
      'fingerprint',v_fingerprint,'source','provider_detail_v1','checked_at',now());
    IF r.can_apply THEN
      IF NOT p_dry_run THEN
        UPDATE public.venues v SET category=r.proposed,
          enrichment_status=jsonb_set(coalesce(v.enrichment_status,'{}'::jsonb),
            '{category_reconcile}',v_evidence || jsonb_build_object('status','applied','to',r.proposed))
        WHERE v.id=r.id AND v.category=r.previous_category;
        -- Retire stale machine suggestions, retaining their evidence in the inbox.
        UPDATE public.entity_review_queue q SET status='superseded'
        WHERE q.entity_type='venue' AND q.entity_id=r.id AND q.field='category' AND q.status='open';
      END IF;
      v_applied := v_applied+1;
    ELSE
      IF NOT p_dry_run THEN
        INSERT INTO public.entity_review_queue
          (entity_type,entity_id,field,proposed_value,citations,confidence,model,status)
        VALUES ('venue',r.id,'category',jsonb_build_object('value',r.proposed),
          v_evidence || jsonb_build_object('reason',CASE WHEN cardinality(r.categories)>1
            THEN 'Detailed providers disagree; choose primary venue function'
            ELSE 'Sensitive category transition requires individual review' END),
          0.75,'provider-detail-v1','open')
        ON CONFLICT DO NOTHING;
        UPDATE public.venues v SET needs_attention=true,
          enrichment_status=jsonb_set(coalesce(v.enrichment_status,'{}'::jsonb),
            '{category_reconcile}',v_evidence || jsonb_build_object('status','review'))
        WHERE v.id=r.id AND v.category=r.previous_category;
      END IF;
      v_review := v_review+1;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('applied',v_applied,'review',v_review,'dry_run',p_dry_run);
END;
$$;
REVOKE ALL ON FUNCTION public.reconcile_venue_categories(integer,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_venue_categories(integer,boolean) TO service_role;

INSERT INTO public.admin_automations(slug,name,description,managed_by,enabled,trigger,conditions,action,schedule)
VALUES ('venue_category_reconcile','Reconcile detailed venue categories',
  'Repair category drift using detailed provider labels across all venue categories. Conflicts and sensitive transitions require individual review.',
  'system',true,'{"type":"schedule"}'::jsonb,'[]'::jsonb,
  '{"type":"cron","jobname":"venue_category_reconcile","command":"SELECT public.reconcile_venue_categories(100,false)"}'::jsonb,
  '15 * * * *')
ON CONFLICT(slug) DO UPDATE SET action=excluded.action,schedule=excluded.schedule,enabled=excluded.enabled;
SELECT cron.schedule('venue_category_reconcile','15 * * * *','SELECT public.reconcile_venue_categories(100,false)');
