-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261213201356 with no repo file — the signature of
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
-- Classify physical venue function using detailed types across providers and explicit names.
-- Avoid planning a SQL CTE for every source record during reconciliation.
CREATE OR REPLACE FUNCTION public.venue_source_category(p_source text,p_payload jsonb)
RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE
  m jsonb;
  tokens text[];
  categories text[];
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

CREATE OR REPLACE FUNCTION public.venue_explicit_name_category(p_name text)
RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE n text := lower(coalesce(p_name,'')); types text[] := ARRAY[]::text[];
BEGIN
  -- A restroom, historical site, nearby landmark or an event is not its host business.
  IF n ~ '\m(toilets?|restrooms?|bathrooms?|parking|car park|behind|near|opposite|site|memorial|festival|party|former)\M'
    OR n ~ '(hard rock caf|rainforest caf)' THEN RETURN NULL; END IF;
  IF n ~ '\m(hotel|hostel|guesthouse|guest house|motel)\M' THEN types:=array_append(types,'hotel'); END IF;
  IF n ~ '\m(gym|fitness|gimnasio|gimnásio|sportclub)\M' THEN types:=array_append(types,'gym'); END IF;
  IF n ~ '\m(sauna|bathhouse|badehaus)\M' AND NOT types && ARRAY['hotel','gym'] THEN types:=array_append(types,'sauna'); END IF;
  IF n ~ '\m(nightclub|night club|discotheque|discothèque|disco|dance club)\M' THEN types:=array_append(types,'club'); END IF;
  IF n ~ '(^|[^[:alnum:]_])(cafe|café|caffè|coffee|kaffee|koffie)([^[:alnum:]_]|$)' THEN types:=array_append(types,'cafe'); END IF;
  IF n ~ '\m(restaurant|ristorante|trattoria|bistro|steakhouse|pizzeria|grill|grille|diner)\M' THEN types:=array_append(types,'restaurant'); END IF;
  IF n ~ '\m(bar|pub|tavern|taproom|kneipe|saloon)\M' AND NOT types && ARRAY['sauna'] THEN types:=array_append(types,'bar'); END IF;
  IF cardinality(types)=1 THEN RETURN types[1]; END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.venue_category_source_matches(p_country text,p_lat numeric,p_lng numeric,p_payload jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE c text; lat double precision; lng double precision;
BEGIN
  c:=upper(coalesce(p_payload#>>'{normalized,location,countryCode}',
    p_payload#>>'{normalized,location,country_code}',p_payload#>>'{normalized,location,country}'));
  IF c ~ '^[A-Z]{2}$' AND p_country ~ '^[A-Z]{2}$' AND c<>p_country THEN RETURN false; END IF;
  IF p_payload#>>'{normalized,location,lat}' ~ '^-?[0-9]+([.][0-9]+)?$'
    AND p_payload#>>'{normalized,location,lng}' ~ '^-?[0-9]+([.][0-9]+)?$' THEN
    lat:=(p_payload#>>'{normalized,location,lat}')::double precision;
    lng:=(p_payload#>>'{normalized,location,lng}')::double precision;
    IF p_lat IS NOT NULL AND p_lng IS NOT NULL AND lat BETWEEN -90 AND 90 AND lng BETWEEN -180 AND 180
      AND (lat<>0 OR lng<>0) AND (p_lat<>0 OR p_lng<>0)
      AND 111000*sqrt(power(lat-p_lat,2)+power((lng-p_lng)*cos(radians(p_lat::double precision)),2))>3000
    THEN RETURN false; END IF;
  END IF;
  RETURN true;
END;
$$;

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
    target:=named; basis:='explicit_name';
  END IF;
  RETURN jsonb_build_object('category',target,'basis',coalesce(basis,'no_signal'));
END;
$$;

CREATE OR REPLACE FUNCTION public.recompute_safety_gated_for_country(p_country_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  update public.venues v
     set safety_gated = public.venue_is_safety_gated(v.country_id, v.city_id, v.category, v.sensitivity_flags)
   where (v.country_id = p_country_id
          or v.city_id in (select id from public.cities where country_id = p_country_id))
     and v.safety_gated is distinct from public.venue_is_safety_gated(v.country_id, v.city_id, v.category, v.sensitivity_flags);

  update public.events e
     set safety_gated = public.location_is_high_risk(e.country_id, e.city_id)
   where (e.country_id = p_country_id
          or e.city_id in (select id from public.cities where country_id = p_country_id))
     and e.safety_gated is distinct from public.location_is_high_risk(e.country_id, e.city_id);

  update public.organizations o
     set safety_gated = public.location_is_high_risk(o.country_id, o.city_id)
   where (o.country_id = p_country_id
          or o.city_id in (select id from public.cities where country_id = p_country_id))
     and o.safety_gated is distinct from public.location_is_high_risk(o.country_id, o.city_id);

  update public.hotels h
     set safety_gated = public.location_is_high_risk(h.country_id, h.city_id)
   where (h.country_id = p_country_id
          or h.city_id in (select id from public.cities where country_id = p_country_id))
     and h.safety_gated is distinct from public.location_is_high_risk(h.country_id, h.city_id);

  update public.queer_villages qv
     set safety_gated = public.location_is_high_risk(qv.country_id, qv.city_id)
   where (qv.country_id = p_country_id
          or qv.city_id in (select id from public.cities where country_id = p_country_id))
     and qv.safety_gated is distinct from public.location_is_high_risk(qv.country_id, qv.city_id);
end;
$function$;

CREATE OR REPLACE FUNCTION public.venue_is_safety_gated(p_country_id uuid,p_city_id uuid,p_category text,p_flags jsonb)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT public.venue_is_safety_gated(p_country_id,p_city_id,p_category)
    OR coalesce(p_flags @> '{"keep_cruising_gate":true}'::jsonb,false);
$$;

CREATE OR REPLACE FUNCTION public.set_venue_safety_gated()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF TG_OP='UPDATE' AND OLD.category='cruising' AND NEW.category IS DISTINCT FROM 'cruising' THEN
    NEW.sensitivity_flags:=coalesce(NEW.sensitivity_flags,'{}'::jsonb)||'{"keep_cruising_gate":true}'::jsonb;
  END IF;
  NEW.safety_gated:=public.venue_is_safety_gated(NEW.country_id,NEW.city_id,NEW.category,NEW.sensitivity_flags);
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER zzzzzz_venues_safety_gated
BEFORE INSERT OR UPDATE OF country_id,city_id,category,country,city,state,sensitivity_flags ON public.venues
FOR EACH ROW EXECUTE FUNCTION public.set_venue_safety_gated();

CREATE OR REPLACE FUNCTION public.gate_cruising_source_venue()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  UPDATE public.venues v SET sensitivity_flags=coalesce(v.sensitivity_flags,'{}'::jsonb)
    ||'{"keep_cruising_gate":true}'::jsonb
  WHERE v.id=NEW.venue_id AND NOT coalesce(v.sensitivity_flags @> '{"keep_cruising_gate":true}'::jsonb,false);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.gate_cruising_source_venue() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER gate_cruising_source_venue AFTER INSERT OR UPDATE OF source_slug,venue_id ON public.venue_sources
FOR EACH ROW WHEN (NEW.source_slug='gays-cruising') EXECUTE FUNCTION public.gate_cruising_source_venue();

CREATE OR REPLACE FUNCTION public.guard_venue_category_detail()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE categories text[]; sources text[]; decision jsonb;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    NEW.enrichment_status:=jsonb_set(coalesce(NEW.enrichment_status,'{}'::jsonb),'{category_backfill}',
      coalesce(NEW.enrichment_status->'category_backfill','{}'::jsonb)||jsonb_build_object(
        'from',OLD.category,'applied',NEW.category,'status','applied','source','manual_category_edit',
        'decided_at',now(),'decided_by',auth.uid()));
    RETURN NEW;
  END IF;
  IF NEW.enrichment_status->'category_backfill'->>'decided_at' IS DISTINCT FROM
       OLD.enrichment_status->'category_backfill'->>'decided_at'
     AND coalesce(NEW.enrichment_status->'category_backfill'->>'decided_by','internal')<>'internal'
  THEN RETURN NEW; END IF;
  IF OLD.verified_by IS NOT NULL
    OR (coalesce(OLD.enrichment_status->'category_backfill' ? 'decided_at',false)
        AND coalesce(OLD.enrichment_status->'category_backfill'->>'decided_by','human')<>'internal')
    OR EXISTS(SELECT 1 FROM public.entity_review_queue q WHERE q.entity_type='venue'
      AND q.entity_id=NEW.id AND q.field='category' AND q.status IN ('approved','rejected'))
  THEN NEW.category:=OLD.category; RETURN NEW; END IF;
  SELECT array_agg(DISTINCT c) FILTER(WHERE c IS NOT NULL),array_agg(DISTINCT s.source_slug ORDER BY s.source_slug)
  INTO categories,sources FROM public.venue_sources s
  CROSS JOIN LATERAL public.venue_source_category(s.source_slug,s.payload) c
  WHERE s.venue_id=NEW.id
    AND public.venue_category_source_matches(NEW.country,NEW.latitude,NEW.longitude,s.payload);
  decision:=public.resolve_venue_primary_category(NEW.name,OLD.category,categories,sources);
  IF decision->>'category' IS NOT NULL AND decision->>'category'<>'cruising'
    AND NEW.category IS DISTINCT FROM decision->>'category' THEN
    NEW.enrichment_status:=jsonb_set(coalesce(NEW.enrichment_status,'{}'::jsonb),'{category_write_guard}',
      jsonb_build_object('requested',NEW.category,'kept',decision->>'category',
        'basis',decision->>'basis','source','primary_category_v2','checked_at',now()));
    NEW.category:=decision->>'category';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.reconcile_venue_categories(p_batch integer DEFAULT 100,p_dry_run boolean DEFAULT true)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
  PERFORM public.assert_admin_or_internal();
  WITH signals AS MATERIALIZED (
    SELECT s.venue_id,s.source_slug,s.source_url,s.payload_hash,
      public.venue_source_category(s.source_slug,s.payload) category
    FROM public.venue_sources s JOIN public.venues v ON v.id=s.venue_id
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
    FROM public.venues v LEFT JOIN evidence e ON e.venue_id=v.id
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
