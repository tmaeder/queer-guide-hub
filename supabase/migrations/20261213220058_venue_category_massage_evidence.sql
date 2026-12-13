-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261213220058 with no repo file — the signature of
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
-- Match both existing Spartacus importers: appointment-based massage services use Other, not sauna map icons.
CREATE OR REPLACE FUNCTION public.venue_source_category(p_source text,p_payload jsonb)
RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE
  m jsonb;
  tokens text[];
  categories text[];
  lead text; label text; venue_name text;
  token text;
BEGIN
  IF p_source NOT IN ('spartacus','lavenderatlas','osm','outxout','tomtom','yelp','google','unknown','prideplaces') THEN RETURN NULL; END IF;
  m := p_payload->'normalized'->'metadata';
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
    WHEN 'outxout' THEN
      IF jsonb_typeof(p_payload->'raw'->'type_tags')='array' THEN
        SELECT array_agg(lower(value)) INTO tokens FROM jsonb_array_elements_text(p_payload->'raw'->'type_tags');
      END IF;
      venue_name:=lower(coalesce(p_payload->'raw'->>'venue_name',p_payload->'normalized'->>'name',''));
      lead:=lower(coalesce(p_payload->'raw'->>'description',p_payload->'raw'->>'tagline',''));
      IF venue_name<>'' AND left(lead,length(venue_name))=venue_name THEN lead:=substr(lead,length(venue_name)+1); END IF;
      label:=(regexp_match(left(lead,180),'\m(nightclub|dance club|bar|pub|restaurant|cafe|café|coffee shop|hotel|sauna|bathhouse|gym)\M'))[1];
      IF label IN ('bar','pub') AND (tokens && ARRAY['bar','pub','neighborhood-bar','dance-bar','dive-bar','drag-bar','cocktail-lounge','leather-bar','sports-bar','video-bar','piano-bar']
        OR p_payload->'raw'->>'venue_category'='Bars') THEN RETURN 'bar'; END IF;
      IF (label='hotel' OR venue_name ~ '\mhotel\M') AND tokens && ARRAY['hotel'] THEN RETURN 'hotel'; END IF;
      IF label='restaurant' AND tokens && ARRAY['restaurant'] THEN RETURN 'restaurant'; END IF;
      IF label IN ('cafe','café','coffee shop') AND tokens && ARRAY['cafe'] THEN RETURN 'cafe'; END IF;
      -- These are provider venue types, not amenity or nightlife-directory buckets.
      IF tokens && ARRAY['nightclub'] THEN RETURN 'club'; END IF;
      IF tokens && ARRAY['bathhouse','sauna'] THEN RETURN 'sauna'; END IF;
    WHEN 'tomtom' THEN
      SELECT array_agg(lower(c->>'code')) INTO tokens
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_payload->'raw'->'poi'->'classifications')='array'
        THEN p_payload->'raw'->'poi'->'classifications' ELSE '[]'::jsonb END) c;
    WHEN 'prideplaces' THEN
      SELECT array_agg(lower(value)) INTO tokens FROM jsonb_array_elements_text(
        CASE WHEN jsonb_typeof(m->'source_subcategories')='array' THEN m->'source_subcategories' ELSE '[]'::jsonb END);
    ELSE
      IF jsonb_typeof(p_payload->'raw'->'tags')='string' THEN
        tokens := string_to_array(lower(p_payload->'raw'->>'tags'),',');
      END IF;
  END CASE;
  IF tokens IS NOT NULL THEN
    SELECT array_agg(DISTINCT category) INTO categories FROM (
      SELECT CASE trim(t)
        WHEN 'nightclub' THEN 'club' WHEN 'night club' THEN 'club' WHEN 'dance club' THEN 'club'
        WHEN 'disco' THEN 'club' WHEN 'discotheque' THEN 'club' WHEN 'night_club' THEN 'club'
        WHEN 'cafe' THEN 'cafe' WHEN 'café' THEN 'cafe' WHEN 'cafes' THEN 'cafe'
        WHEN 'cafés' THEN 'cafe' WHEN 'coffee shop' THEN 'cafe' WHEN 'coffee-shop' THEN 'cafe'
        WHEN 'coffee_shops' THEN 'cafe' WHEN 'coffee_shop' THEN 'cafe'
        WHEN 'sauna' THEN 'sauna' WHEN 'gay sauna' THEN 'sauna' WHEN 'bathhouse' THEN 'sauna'
        WHEN 'bar' THEN 'bar' WHEN 'bars' THEN 'bar' WHEN 'gay bar' THEN 'bar'
        WHEN 'neighborhood-bar' THEN 'bar' WHEN 'dive-bar' THEN 'bar' WHEN 'cocktail-lounge' THEN 'bar'
        WHEN 'drag-bar' THEN 'bar' WHEN 'dance-bar' THEN 'bar' WHEN 'leather-bar' THEN 'bar'
        WHEN 'sports-bar' THEN 'bar' WHEN 'piano-bar' THEN 'bar' WHEN 'video-bar' THEN 'bar'
        WHEN 'pub' THEN 'bar' WHEN 'pubs' THEN 'bar' WHEN 'wine-bar' THEN 'bar'
        WHEN 'hotel' THEN 'hotel' WHEN 'hotels' THEN 'hotel'
        WHEN 'shop' THEN 'shop' WHEN 'sex shop' THEN 'shop' WHEN 'bookshop' THEN 'shop'
        WHEN 'gym' THEN 'gym' WHEN 'fitness_club' THEN 'gym' WHEN 'health_club' THEN 'gym'
        WHEN 'theater' THEN 'theater' WHEN 'theatre' THEN 'theater'
        WHEN 'museum' THEN 'gallery' WHEN 'community-center' THEN 'community_center'
        WHEN 'restaurant' THEN CASE WHEN p_source='outxout' THEN 'restaurant' END
      END category FROM unnest(tokens) t
    ) x WHERE category IS NOT NULL;
    IF cardinality(categories)=1 THEN RETURN categories[1]; END IF;
    RETURN NULL;
  END IF;
  RETURN CASE token
    WHEN 'spartacus:bars' THEN 'bar'
    WHEN 'spartacus:danceclubs' THEN 'club'
    WHEN 'spartacus:cafes' THEN 'cafe'
    WHEN 'spartacus:restaurants' THEN 'restaurant'
    WHEN 'spartacus:saunas' THEN 'sauna'
    WHEN 'spartacus:mensclubs' THEN 'cruising'
    WHEN 'spartacus:massage' THEN 'other'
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

CREATE OR REPLACE FUNCTION public.reconcile_venue_categories(p_batch integer,p_dry_run boolean,p_partition integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
  PERFORM public.assert_admin_or_internal();
  IF p_partition IS NOT NULL AND (p_partition<0 OR p_partition>23) THEN RAISE EXCEPTION 'invalid catalog partition' USING ERRCODE='22023'; END IF;
  WITH eligible AS MATERIALIZED (
    SELECT v.id FROM public.venues v
    WHERE (p_partition IS NULL OR get_byte(uuid_send(v.id),0)%24=p_partition)
      AND v.duplicate_of_id IS NULL AND v.closed_at IS NULL AND v.review_status IS DISTINCT FROM 'archived'
      AND ((v.name ~* '(sauna|bathhouse|badehaus|hotel|hostel|guest.?house|motel|gym|fitness|gimnasio|gimnásio|sportclub|night.?club|disco|dance club|cafe|café|caffè|coffee|kaffee|koffie|restaurant|ristorante|trattoria|bistro|steakhouse|pizzeria|grill|diner|bar|pub|tavern|taproom|kneipe|saloon)'
            AND public.venue_explicit_name_category(v.name) IS NOT NULL
            AND public.venue_explicit_name_category(v.name)<>v.category)
        OR (v.name ~* '\mclub\M' AND v.category IN ('bar','restaurant','other','outdoor','community_center'))
        OR v.enrichment_status->'category_reconcile'->>'status'='review'
        OR v.category='other'
        OR EXISTS(SELECT 1 FROM public.venue_sources s WHERE s.venue_id=v.id AND (s.source_slug='outxout'
          OR (s.source_slug='spartacus' AND s.payload#>>'{normalized,metadata,category_label}'='Massage'))))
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
