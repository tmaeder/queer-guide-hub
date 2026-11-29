-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 99991795957621 with no repo file — the signature of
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
-- Preserve native event writes/review gates; change only geographic lookup.
-- Hollywood locality coordinates resolve to Los Angeles, never Hollywood FL.
CREATE OR REPLACE FUNCTION public.commit_event_staging_item(p_staging_id uuid, p_actor text DEFAULT 'pipeline-commit'::text)
 RETURNS TABLE(event_id uuid, action text)
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_gap_before jsonb; v_gap_after jsonb; v_gap_donor jsonb;
  v_stage       RECORD;
  v_norm        JSONB;
  v_enr         JSONB;
  v_loc         JSONB;
  v_meta        JSONB;
  v_source_slug TEXT;
  v_source_eid  TEXT;
  v_title       TEXT;
  v_description TEXT;
  v_event_type  TEXT;
  v_start       TIMESTAMPTZ;
  v_end         TIMESTAMPTZ;
  v_venue_id    UUID;
  v_venue_name  TEXT;
  v_city        TEXT;
  v_country     TEXT;
  v_address     TEXT;
  v_state       TEXT;
  v_postal      TEXT;
  v_city_id     UUID;
  v_geo_reason  TEXT;
  v_country_id  UUID;
  v_lat         NUMERIC;
  v_lng         NUMERIC;
  v_website     TEXT;
  v_ticket_url  TEXT;
  v_edition     TEXT;
  v_timezone    TEXT;
  v_images      TEXT[];
  v_existing_id UUID;
  v_payload     JSONB;
  v_hash        TEXT;
  v_lock_key    BIGINT;
  v_action      TEXT;
  v_result_id   UUID;
BEGIN
  SELECT * INTO v_stage FROM public.ingestion_staging WHERE id = p_staging_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'staging_item_not_found: %', p_staging_id; END IF;
  IF v_stage.target_table <> 'events' THEN RAISE EXCEPTION 'not_an_event_staging_item: target=%', v_stage.target_table; END IF;
  IF v_stage.disposition IN ('inserted','updated','committed','rejected') THEN
    event_id := v_stage.target_record_id; action := 'noop'; RETURN NEXT; RETURN;
  END IF;

  v_norm := coalesce(v_stage.normalized_data, '{}'::jsonb);
  v_enr  := coalesce(v_stage.enriched_data,   '{}'::jsonb);
  v_loc  := coalesce(v_norm->'location', '{}'::jsonb);
  v_meta := coalesce(v_norm->'metadata', v_stage.raw_data, '{}'::jsonb);

  v_title       := nullif(btrim(coalesce(v_norm->>'title', v_norm->>'name')), '');
  v_description := nullif(btrim(coalesce(v_norm->>'description', v_enr->>'description')), '');
  v_event_type  := coalesce(nullif(v_norm->>'event_type',''), 'other');
  v_start       := nullif(coalesce(v_norm->>'start_date', v_norm->'dates'->>'start'),'')::timestamptz;
  v_end         := nullif(coalesce(v_norm->>'end_date', v_norm->'dates'->>'end'),'')::timestamptz;
  v_venue_id    := nullif(v_norm->>'venue_id','')::uuid;
  v_venue_name  := nullif(btrim(coalesce(v_norm->>'venue_name', v_meta->>'venue_name')), '');
  v_city        := nullif(btrim(coalesce(v_loc->>'city', v_norm->>'city')), '');
  v_country     := nullif(btrim(coalesce(v_loc->>'country_code', v_loc->>'countryCode', v_loc->>'country', v_norm->>'country')), '');
  v_address     := nullif(btrim(coalesce(v_loc->>'address', v_norm->>'address')), '');
  v_state       := nullif(btrim(coalesce(v_loc->>'state', v_loc->>'region', v_norm->>'state',
    CASE WHEN v_stage.source_name='ticketmaster' THEN v_stage.raw_data#>>'{_embedded,venues,0,state,name}' END,
    CASE WHEN v_stage.source_name='ticketmaster' THEN v_stage.raw_data#>>'{_embedded,venues,0,state,stateCode}' END)), '');
  v_postal      := nullif(btrim(coalesce(v_loc->>'postal_code', v_loc->>'postcode', v_norm->>'postal_code',
    CASE WHEN v_stage.source_name='ticketmaster' THEN v_stage.raw_data#>>'{_embedded,venues,0,postalCode}' END)), '');
  v_lat         := nullif(coalesce(v_loc->>'lat', v_norm->>'latitude'),'')::numeric;
  v_lng         := nullif(coalesce(v_loc->>'lng', v_norm->>'longitude'),'')::numeric;
  v_website     := nullif(btrim(v_norm->>'website'), '');
  v_ticket_url  := nullif(btrim(coalesce(v_norm->>'ticket_url', v_norm->'urls'->>0)), '');
  v_edition     := nullif(btrim(v_norm->>'edition'), '');
  v_timezone    := nullif(btrim(coalesce(v_loc->>'timezone', v_norm->>'timezone',
    CASE WHEN v_stage.source_name='ticketmaster' THEN v_stage.raw_data#>>'{_embedded,venues,0,timezone}' END)), '');

  IF jsonb_typeof(v_norm->'images') = 'array' THEN
    SELECT array_agg(value::text) INTO v_images FROM jsonb_array_elements_text(v_norm->'images');
  END IF;

  v_source_slug := coalesce(v_stage.source_name, v_stage.source_type, 'unknown');
  v_source_eid  := coalesce(v_stage.source_entity_id, v_meta->>'id', v_meta->>'external_id', v_meta->>'source_id');

  IF v_title IS NULL THEN RAISE EXCEPTION 'event_missing_title: staging=%', p_staging_id; END IF;
  IF v_start IS NULL THEN RAISE EXCEPTION 'event_missing_start_date: staging=%', p_staging_id; END IF;

  v_lock_key := hashtextextended(
    public.normalize_name(v_title) || '|' ||
    coalesce(v_venue_id::text, coalesce(v_city,'')) || '|' ||
    to_char(v_start, 'YYYY-MM-DD HH24'),
    0
  );
  PERFORM pg_advisory_xact_lock(v_lock_key);

  IF v_source_eid IS NOT NULL THEN
    SELECT es.event_id INTO v_existing_id FROM public.event_sources es
    WHERE es.source_slug = v_source_slug AND es.source_entity_id = v_source_eid LIMIT 1;
  END IF;

  IF v_existing_id IS NULL AND v_stage.dedup_match_id IS NOT NULL
     AND coalesce(v_stage.dedup_match_table,'events') = 'events'
     AND v_stage.dedup_status IN ('duplicate','merge_candidate') THEN
    v_existing_id := v_stage.dedup_match_id;
  END IF;

  -- Geo resolution — absent entirely before this migration, which is why 26,840
  -- live events carried a country STRING but a NULL country_id. Mirrors the
  -- venue RPC: country first (independent of city), then city scoped by it.
  -- The venue the event belongs to is the most specific signal, so it wins.
  IF v_venue_id IS NOT NULL THEN
    SELECT v.city_id, v.country_id INTO v_city_id, v_country_id
    FROM public.venues v WHERE v.id = v_venue_id;
  END IF;

  IF v_country_id IS NULL AND v_country IS NOT NULL THEN
    SELECT id INTO v_country_id FROM public.countries
    WHERE duplicate_of_id IS NULL
      AND (upper(code) = upper(v_country) OR lower(name) = lower(v_country)
           OR lower(name) = lower(regexp_replace(regexp_replace(btrim(v_country), '^the\s+', '', 'i'), '\s+of\s+america$', '', 'i')))
    LIMIT 1;
  END IF;
  -- events.country carries ISO2 (events_country_iso2_check): store the code
  -- when resolved; drop unresolvable full text rather than violate the CHECK.
  IF v_country_id IS NOT NULL THEN
    SELECT upper(c2.code) INTO v_country FROM public.countries c2 WHERE c2.id = v_country_id;
  ELSIF v_country IS NOT NULL AND v_country !~ '^[A-Za-z]{2}$' THEN
    v_country := NULL;
  END IF;

  IF v_city_id IS NULL AND v_city IS NOT NULL AND v_country_id IS NOT NULL THEN
    -- Use the canonical locality/municipality, region and coordinate evidence.
    -- Never choose a global population winner or create a city during a commit.
    SELECT r.city_id,r.reason INTO v_city_id,v_geo_reason
    FROM public.city_resolve_or_create(
      p_name=>v_city,p_country_id=>v_country_id,p_region_hint=>v_state,
      p_lat=>v_lat,p_lng=>v_lng,p_allow_create=>false,
      p_source_slug=>v_source_slug,p_actor=>'pipeline-commit',
      p_requester=>'event_staging',p_requester_ref=>p_staging_id,
      p_postal_code=>v_postal
    ) r;
    IF v_city_id IS NULL AND v_geo_reason IS NOT NULL AND v_geo_reason<>'create_not_allowed' THEN
      RAISE EXCEPTION 'event_city_resolution_refused: %',v_geo_reason USING ERRCODE='23514';
    END IF;
  END IF;

  v_payload := jsonb_build_object('raw', v_stage.raw_data, 'normalized', v_norm, 'enriched', v_enr);
  v_hash := encode(extensions.digest(v_payload::text, 'sha256'), 'hex');

  IF v_existing_id IS NULL THEN
    INSERT INTO public.events (
      title, description, event_type, start_date, end_date,
      venue_id, venue_name, address, city, country,
      city_id, country_id, state, postal_code,
      latitude, longitude, website, ticket_url, edition,
      timezone, images,
      data_source, external_id, last_synced_at, last_refreshed_at,
      status, created_at, updated_at
    ) VALUES (
      v_title, v_description, v_event_type, v_start, v_end,
      v_venue_id, v_venue_name, v_address,
      v_city, v_country,
      v_city_id, v_country_id, v_state, v_postal,
      v_lat, v_lng, v_website, v_ticket_url, v_edition,
      v_timezone, v_images,
      v_source_slug, v_source_eid, now(), now(),
      'active', now(), now()
    ) RETURNING id INTO v_result_id;
    v_action := 'inserted';
  ELSE
    SELECT to_jsonb(t) INTO v_gap_before FROM public.events t WHERE id=v_existing_id FOR UPDATE; UPDATE public.events e SET
      description = public.merge_gap_value(e.description, v_description),
      address     = coalesce(nullif(e.address,''), v_address, e.address),
      venue_name  = coalesce(nullif(e.venue_name,''), v_venue_name, e.venue_name),
      end_date    = coalesce(e.end_date, v_end),
      latitude = CASE WHEN e.latitude IS NULL AND e.longitude IS NULL AND v_lat BETWEEN -90 AND 90 AND v_lng BETWEEN -180 AND 180 THEN v_lat ELSE e.latitude END,
      longitude = CASE WHEN e.latitude IS NULL AND e.longitude IS NULL AND v_lat BETWEEN -90 AND 90 AND v_lng BETWEEN -180 AND 180 THEN v_lng ELSE e.longitude END,
      city_id     = coalesce(e.city_id, v_city_id),
      country_id  = coalesce(e.country_id, v_country_id),
      state       = coalesce(e.state, v_state),
      postal_code = public.merge_gap_value(e.postal_code, v_postal),
      website     = public.merge_gap_value(e.website, v_website),
      ticket_url  = public.merge_gap_value(e.ticket_url, v_ticket_url),
      edition     = coalesce(e.edition, v_edition),
      timezone    = public.merge_gap_value(e.timezone, v_timezone),
      images      = CASE WHEN array_length(e.images,1) IS NULL THEN v_images ELSE e.images END,
      last_refreshed_at = now(),
      updated_at  = now()
    WHERE e.id = v_existing_id; SELECT to_jsonb(t) INTO v_gap_after FROM public.events t WHERE id=v_existing_id;
          SELECT public.merge_gap_normalized('event',normalized_data,enriched_data) INTO v_gap_donor FROM public.ingestion_staging WHERE id=p_staging_id;
          PERFORM public.merge_gap_write('events',v_existing_id,public.merge_gap_patch('event',v_gap_after,v_gap_donor));
          SELECT to_jsonb(t) INTO v_gap_after FROM public.events t WHERE id=v_existing_id;
    v_result_id := v_existing_id;
    v_action    := 'updated';
  END IF;

  IF v_source_eid IS NOT NULL THEN
    INSERT INTO public.event_sources AS es (
      event_id, source_slug, source_entity_id, source_url, payload, payload_hash,
      confidence, is_primary, first_seen_at, last_seen_at
    ) VALUES (
      v_result_id, v_source_slug, v_source_eid,
      nullif(btrim(v_meta->>'url'), ''), v_payload, v_hash,
      coalesce(v_stage.ai_confidence_score, 1.0),
      v_action = 'inserted', now(), now()
    )
    ON CONFLICT (source_slug, source_entity_id) DO UPDATE SET
      payload = EXCLUDED.payload, payload_hash = EXCLUDED.payload_hash,
      confidence = EXCLUDED.confidence, last_seen_at = now();
  END IF;

  UPDATE public.ingestion_staging SET
    disposition = v_action, target_record_id = v_result_id,
    processed_at = now(), updated_at = now()
  WHERE id = p_staging_id;

  INSERT INTO public.ingestion_events (staging_id, stage, old_status, new_status, actor, payload)
  VALUES (p_staging_id, 'commit', v_stage.disposition, v_action, p_actor,
          jsonb_build_object('field_transfer',public.merge_gap_changes('event',v_gap_before,v_gap_after),'source_slug', v_source_slug, 'source_entity_id', v_source_eid,
                             'action', v_action, 'event_id', v_result_id, 'target_table', 'events'));

  event_id := v_result_id; action := v_action; RETURN NEXT;
END;
$function$
;
