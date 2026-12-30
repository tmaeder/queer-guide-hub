-- Full-project, rollback-only regression. Requires the genuine Ticketmaster
-- source payloads from the original event canary. Not scratch SQL.
BEGIN;
DO $test$
DECLARE s record;r record;v_us uuid;v_la uuid;v_fl uuid;v_id uuid;v_staging uuid;v_count integer:=0;v_cities bigint;
BEGIN
 SELECT id INTO STRICT v_us FROM public.countries WHERE code='US' AND duplicate_of_id IS NULL;
 SELECT id INTO STRICT v_la FROM public.cities WHERE wikidata_qid='Q65' AND country_id=v_us AND duplicate_of_id IS NULL;
 SELECT id INTO STRICT v_fl FROM public.cities WHERE name='Hollywood' AND region_code='US-FL' AND country_id=v_us AND duplicate_of_id IS NULL;
 SELECT count(*) INTO v_cities FROM public.cities;
 -- Locality matching must distinguish the California neighborhood from its
 -- distant Florida namesake, without changing the canonical city registry.
 SELECT * INTO r FROM public.city_resolve_or_create(p_name=>'Hollywood',p_country_id=>v_us,
  p_region_hint=>'California',p_lat=>34.0834329,p_lng=>-118.367284,p_allow_create=>false);
 IF r.city_id IS DISTINCT FROM v_la OR r.match_type<>'locality_of_municipality' THEN RAISE EXCEPTION 'California locality not resolved';END IF;
 SELECT * INTO r FROM public.city_resolve_or_create(p_name=>'Hollywood',p_country_id=>v_us,
  p_region_hint=>'Florida',p_lat=>26.021389,p_lng=>-80.175,p_allow_create=>false);
 IF r.city_id IS DISTINCT FROM v_fl THEN RAISE EXCEPTION 'Florida namesake changed';END IF;
 FOR s IN SELECT DISTINCT ON(source_entity_id) * FROM public.ingestion_staging
  WHERE source_name='ticketmaster' AND source_entity_id IN('rZ7HnEZ1Afo6Of','rZ7HnEZ1Afo6rf')
   AND ai_validation_status='approved' AND review_status='approved'
  ORDER BY source_entity_id,created_at DESC,id LOOP
  -- Reuse genuine source geography with isolated rollback-only identities so
  -- this tests a fresh insert even after the real canary has already committed.
  v_staging:=gen_random_uuid();
  INSERT INTO public.ingestion_staging(id,target_table,entity_type,source_type,source_name,
   source_entity_id,idempotency_key,raw_data,normalized_data,enriched_data,
   disposition,ai_validation_status,ai_confidence_score,dedup_status,review_status)
  VALUES(v_staging,'events','event',s.source_type,s.source_name,
   'geography-regression:'||v_staging::text,v_staging::text,s.raw_data,
   jsonb_set(s.normalized_data,'{name}',to_jsonb((s.normalized_data->>'name')||' [rollback regression '||v_staging::text||']')),
   s.enriched_data,'pending',s.ai_validation_status,s.ai_confidence_score,'unique',s.review_status);
  -- Optional source codes may be present but empty. The real country name must
  -- remain usable, including on old staging payloads with no code at all.
  IF v_count=0 THEN
   UPDATE public.ingestion_staging SET normalized_data=jsonb_set(normalized_data,'{location,country_code}','""'::jsonb) WHERE id=v_staging;
  END IF;
  SELECT event_id INTO v_id FROM public.commit_event_staging_item(v_staging,'geography-regression');
  IF NOT EXISTS(SELECT 1 FROM public.events WHERE id=v_id AND city_id=v_la AND country_id=v_us
    AND latitude=34.0834329 AND longitude=-118.367284 AND state='California'
    AND postal_code='90046' AND timezone='America/Los_Angeles') THEN
   RAISE EXCEPTION 'Native event geography or source details incorrect';
  END IF;
  -- The existing geographic guard must still reject a contradictory link.
  BEGIN
   UPDATE public.events SET city_id=v_fl WHERE id=v_id;
   RAISE EXCEPTION 'Geographic guard bypassed';
  EXCEPTION WHEN check_violation THEN
   IF SQLERRM NOT LIKE 'City conflicts with location coordinates:%' THEN RAISE;END IF;
  END;
  v_count:=v_count+1;
 END LOOP;
 IF v_count<>2 THEN RAISE EXCEPTION 'Expected two genuine source records, got %',v_count;END IF;
 IF (SELECT count(*) FROM public.cities)<>v_cities THEN RAISE EXCEPTION 'Commit created a city';END IF;
END $test$;
SELECT 'two_real_events_native_commit_and_geographic_guards_passed' result;
ROLLBACK;
