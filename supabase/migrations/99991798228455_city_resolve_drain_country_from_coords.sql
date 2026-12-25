-- city_resolve_queue: give the drain the input it needs, link the requester on
-- resolve, and work every currently parked row to a final state.
--
-- What was wrong (measured 2026-12-25): 1,743 rows parked as data_unavailable,
-- 0 pending. 1,624 were venue rows whose last_error was no_country although
-- every one carries coordinates: backfill-venue-cities queued its refusals
-- WITHOUT the country it had, and city_resolve_or_create refuses no_country
-- before reading anything else. The outcome was fixed at enqueue. And a venue
-- row carried no requester_ref, so even a successful resolve linked no venue.
--
-- 1. State 'closed': decided, nothing to link (the birthplace is a country or a
--    US state, or no venue is still waiting for the answer). Distinct from
--    'resolved' (a city was found) and 'data_unavailable' (still undecided).
-- 2. The drain takes the country from, in order: the row's hint, the
--    requesting venue's own country_id, the coordinate polygon (match_kind
--    'contains' only). Measured: the polygon puts Ornex and Cap-d'Ail (both
--    France) in CH and MC, so it ranks below the venue's own country.
--    A row with none of the three closes at once as missing_input:no_country
--    instead of spending three identical retries: the queue now says whether
--    the CALLER sent too little or the place is genuinely unresolvable.
-- 3. Non-personality rows retry match-only (a dry run would have created
--    "Derry and Strabane District", a district). On resolve the drain links
--    the requesting venue when it still has no city.
-- 4. One-shot over the parked rows (decisions read row by row, see below).
--
-- The producer half (country + venue id passed at enqueue) is in
-- supabase/functions/backfill-venue-cities/index.ts.

alter table public.city_resolve_queue drop constraint city_resolve_queue_state_check;
alter table public.city_resolve_queue add constraint city_resolve_queue_state_check
  check (state = any (array['pending', 'resolved', 'data_unavailable', 'closed']));

CREATE OR REPLACE FUNCTION public.run_city_resolve_drain(p_batch integer DEFAULT 50)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  r               record;
  res             record;
  v_country       uuid;
  v_is_venue      boolean;
  v_automation_id uuid;
  v_run_id        bigint;
  v_enabled       boolean;
  v_started_at    timestamptz := now();
  n_resolved      int := 0;
  n_retry         int := 0;
  n_terminal      int := 0;
  n_closed        int := 0;
  n_linked        int := 0;
  n_venues        int := 0;
BEGIN
  SELECT id, enabled INTO v_automation_id, v_enabled
  FROM public.admin_automations WHERE slug = 'city_resolve_drain';

  INSERT INTO public.admin_automation_runs
    (automation_id, automation_slug, started_at, status, items_examined, items_changed)
  VALUES (v_automation_id, 'city_resolve_drain', v_started_at, 'success', 0, 0)
  RETURNING id INTO v_run_id;

  IF v_enabled IS DISTINCT FROM true THEN
    UPDATE public.admin_automation_runs
       SET finished_at = now(), summary = jsonb_build_object('skipped', true, 'reason', 'paused')
     WHERE id = v_run_id;
    UPDATE public.admin_automations
       SET last_run_at = v_started_at, last_run_status = 'paused' WHERE id = v_automation_id;
    RETURN jsonb_build_object('skipped', true, 'reason', 'paused');
  END IF;

  FOR r IN
    SELECT q.*
      FROM public.city_resolve_queue q
     WHERE q.state = 'pending'
     ORDER BY q.created_at
     LIMIT greatest(1, least(p_batch, 500))
  LOOP
    v_is_venue := r.requester IN ('venue-geocode', 'venue-city-match');
    v_country  := r.country_hint_id;
    IF v_country IS NULL AND v_is_venue AND r.requester_ref IS NOT NULL THEN
      SELECT v.country_id INTO v_country FROM public.venues v WHERE v.id = r.requester_ref;
    END IF;
    IF v_country IS NULL AND r.latitude IS NOT NULL AND r.longitude IS NOT NULL THEN
      SELECT c.id INTO v_country
        FROM public.geo_country_at(r.latitude, r.longitude) g
        JOIN public.countries c ON c.code = g.iso_a2 AND c.duplicate_of_id IS NULL
       WHERE g.match_kind = 'contains'
       LIMIT 1;
    END IF;

    -- The caller sent too little to decide anything: say so, do not retry.
    IF v_country IS NULL THEN
      UPDATE public.city_resolve_queue
         SET state = 'closed', attempts = r.attempts + 1,
             last_error = 'missing_input:no_country', updated_at = now()
       WHERE id = r.id;
      n_closed := n_closed + 1;
      CONTINUE;
    END IF;

    SELECT * INTO res FROM public.city_resolve_or_create(
      p_name             => coalesce(r.base_name, r.raw_name, r.birth_place),
      p_country_id       => v_country,
      p_region_hint      => r.region_hint,
      p_lat              => r.latitude,
      p_lng              => r.longitude,
      p_source_slug      => coalesce(r.requester, 'city-resolve-drain'),
      -- Only a personality row may mint a city here: venue creation is decided
      -- by the venue geocoder's own name classifier, which this job lacks.
      p_allow_create     => (r.personality_id IS NOT NULL OR coalesce(r.requester, 'personality') = 'personality'),
      -- 'drain', never 'admin': the admin actor waives the evidence bar.
      p_actor            => 'drain'
    );

    -- The alias arm can match far afield ("Augst" -> Aeugst am Albis, 65 km,
    -- confidence 0.95). A match 30 km from the row's own coordinates is not
    -- this place: refuse it rather than link a venue to the wrong town.
    IF res.city_id IS NOT NULL AND r.latitude IS NOT NULL AND EXISTS (
         SELECT 1 FROM public.cities c WHERE c.id = res.city_id AND c.latitude IS NOT NULL
            AND public.haversine_m(r.latitude, r.longitude, c.latitude, c.longitude) > 30000) THEN
      res.city_id := NULL;
      res.reason  := 'match_too_far';
    END IF;

    IF res.city_id IS NOT NULL THEN
      UPDATE public.city_resolve_queue
         SET state = 'resolved', last_error = NULL, updated_at = now()
       WHERE id = r.id;
      n_resolved := n_resolved + 1;

      IF r.personality_id IS NOT NULL THEN
        UPDATE public.personalities p
           SET city_id = res.city_id
         WHERE p.id = r.personality_id AND p.city_id IS NULL;
        IF FOUND THEN n_linked := n_linked + 1; END IF;
      END IF;
      -- Fill-if-empty: a venue someone linked since is never overwritten.
      IF v_is_venue AND r.requester_ref IS NOT NULL THEN
        UPDATE public.venues v
           SET city_id = res.city_id
         WHERE v.id = r.requester_ref AND v.city_id IS NULL;
        IF FOUND THEN n_venues := n_venues + 1; END IF;
      END IF;
    ELSE
      IF r.attempts + 1 >= 3 THEN
        UPDATE public.city_resolve_queue
           SET state = 'data_unavailable', attempts = r.attempts + 1,
               last_error = res.reason, candidates = coalesce(res.candidates, candidates),
               updated_at = now()
         WHERE id = r.id;
        n_terminal := n_terminal + 1;
      ELSE
        UPDATE public.city_resolve_queue
           SET attempts = r.attempts + 1, last_error = res.reason,
               candidates = coalesce(res.candidates, candidates), updated_at = now()
         WHERE id = r.id;
        n_retry := n_retry + 1;
      END IF;
    END IF;
  END LOOP;

  UPDATE public.admin_automation_runs
     SET finished_at = now(),
         items_examined = n_resolved + n_retry + n_terminal + n_closed,
         items_changed  = n_resolved,
         summary = jsonb_build_object('resolved', n_resolved, 'retried', n_retry,
                                      'terminal', n_terminal, 'closed_missing_input', n_closed,
                                      'personalities_linked', n_linked, 'venues_linked', n_venues,
                                      'pending_remaining',
                                      (SELECT count(*) FROM public.city_resolve_queue WHERE state = 'pending'))
   WHERE id = v_run_id;
  UPDATE public.admin_automations
     SET last_run_at = v_started_at, last_run_status = 'success' WHERE id = v_automation_id;

  RETURN jsonb_build_object('resolved', n_resolved, 'retried', n_retry, 'terminal', n_terminal,
                            'closed_missing_input', n_closed, 'personalities_linked', n_linked,
                            'venues_linked', n_venues);
EXCEPTION WHEN OTHERS THEN
  UPDATE public.admin_automation_runs
     SET finished_at = now(), status = 'error', error = SQLERRM WHERE id = v_run_id;
  UPDATE public.admin_automations
     SET last_run_at = v_started_at, last_run_status = 'error' WHERE id = v_automation_id;
  RAISE;
END; $function$;

-- The "drain is dead" sentinel aged pending rows by created_at, so a
-- legitimate requeue of old rows read as a dead drain. A live drain stamps
-- updated_at on every attempt; a dead one stamps nothing.
do $patch_stats$
declare
  v_src text := pg_get_functiondef('public.pipeline_hygiene_stats()'::regprocedure);
  v_old text := E'now() - min(created_at)) / 3600)::int, 0)\n        FROM public.city_resolve_queue WHERE state = ''pending''';
  v_new text := E'now() - min(updated_at)) / 3600)::int, 0)\n        FROM public.city_resolve_queue WHERE state = ''pending''';
begin
  if position(v_new in v_src) > 0 then
    raise notice 'pipeline_hygiene_stats already ages by updated_at; skipping patch';
    return;
  end if;
  if (length(v_src) - length(replace(v_src, v_old, ''))) / length(v_old) <> 1 then
    -- Soft: a body that drifted from this anchor must not abort db push for
    -- the whole repo over a monitoring tweak.
    raise notice 'pipeline_hygiene_stats: resolve_queue age anchor not found; sentinel left on created_at';
    return;
  end if;
  execute replace(v_src, v_old, v_new);
end $patch_stats$;

-- ── One-shot: every parked row to a final state ────────────────────────────
--
-- Venue rows. Only 149 of 1,644 still back a live venue without a city
-- (venue within 50 m of the row's coordinates). The rest close as
-- no_venue_waiting: the venue was linked since, merged or moved.
-- For the 149, the venue's own country_id is the country (all carry one).
-- Default rule, two independent signals before anything is created:
--   * the resolver matches (match-only)                      -> that city
--   * refused because a DIFFERENT city lies < 2 km away:
--       name similar to it (trigram >= 0.5 after stripping "City of",
--       "Subdistrict", "Municipality of"...)                  -> that city
--       (Belfast City -> Belfast, Cercado de Lima -> Lima)
--       else the venue's own address or city text names the place
--                                                             -> create it
--       (Courbevoie, Gentilly, Rochester: real towns beside another)
-- Rows neither rule settles were read by hand; the table below is that call.
-- A row that a later state of the data makes unclassifiable is left parked
-- with a NOTICE rather than aborting db push for the whole repo.
do $oneshot$
declare
  r       record;
  res     record;
  v_nm    text;
  v_cc    text;
  v_city  uuid;
  v_cand  text;
  v_hand  record;
  v_text  text;
  n_closed int := 0; n_matched int := 0; n_similar int := 0; n_created int := 0;
  n_venues int := 0; n_left int := 0; n_pers int := 0; v_pass int;
  strip   text := '\m(city of|city|town of|municipality of|subdistrict|pueblo|cercado de|township)\M';
begin
  perform set_config('app.actor', 'migration:99991798228455_city_resolve_drain_country_from_coords', true);

  create temp table _hand (cc text, raw text, action text, name text, region text) on commit drop;
  insert into _hand values
    ('CH','Augst BL','create','Augst',null),
    ('CH','Oberwil BL','create','Oberwil',null),
    ('FR','Cap-d''Ail','create','Cap-d''Ail',null),
    ('FR','Soorts-Hossegor','create','Soorts-Hossegor',null),
    ('ES','Jesús','create','Jesús',null),
    ('ES','Puig d''en Valls','create','Puig d''en Valls',null),
    ('ES','Tejeda','close','venue_location_too_coarse',null),     -- address is the island only
    ('GR','Municipality of Palaio Faliro','create','Palaio Faliro',null),
    ('GR','Pontikiana','candidate',null,null),                     -- Vouves, 14 m
    ('GB','Gillingham','candidate',null,null),                     -- Medway; address is Chatham
    ('SE','Hästhagen','candidate',null,null),                      -- a district; Nacka is 2 km away
    ('MT','Saint Lawrence','create','San Lawrenz',null),
    ('US','Saint Clairsville','create','St. Clairsville','Ohio'),
    ('US','Larkspur','create','Larkspur','California'),
    ('US','Highland Park','create','Highland Park','New Jersey'),
    ('US','Columbine Valley','create','Columbine Valley','Colorado'),
    ('US','Monaca','create','Monaca','Pennsylvania');

  create temp table _need on commit drop as
  select distinct on (q.id) q.id qid, q.raw_name raw, q.latitude lat, q.longitude lng,
         v.id vid, v.country_id cid, vc.code cc,
         coalesce(v.address, '') || ' | ' || coalesce(v.city, '') vtext
    from public.city_resolve_queue q
    join public.venues v on v.duplicate_of_id is null and v.city_id is null
     and v.latitude is not null and v.country_id is not null
     and abs(v.latitude - q.latitude) < 0.001 and abs(v.longitude - q.longitude) < 0.001
     and public.haversine_m(q.latitude, q.longitude, v.latitude, v.longitude) < 50
    join public.countries vc on vc.id = v.country_id
   where q.state in ('data_unavailable', 'pending')
     and q.requester in ('venue-geocode', 'venue-city-match')
     and q.latitude is not null
   order by q.id, public.haversine_m(q.latitude, q.longitude, v.latitude, v.longitude);

  update public.city_resolve_queue q
     set state = 'closed', last_error = 'no_venue_waiting', updated_at = now()
   where q.state in ('data_unavailable', 'pending')
     and q.requester in ('venue-geocode', 'venue-city-match')
     and not exists (select 1 from _need n where n.qid = q.id);
  get diagnostics n_closed = row_count;

  -- Two passes: a town created by one row (whose venue address names it)
  -- must also catch a sibling row whose venue address does not.
  for v_pass in 1..2 loop
  for r in select n.* from _need n
            where not exists (select 1 from public.city_resolve_queue q
                               where q.id = n.qid and q.state in ('resolved', 'closed'))
            order by cc, raw loop
    v_city := null;
    select * into v_hand from _hand h where h.cc = r.cc and h.raw = r.raw;
    v_nm := btrim(regexp_replace(regexp_replace(r.raw, '^.*/', ''), strip, '', 'gi'));
    if v_hand.action = 'create' then v_nm := v_hand.name; end if;

    if v_hand.action = 'close' then
      update public.city_resolve_queue set state = 'closed', last_error = v_hand.name,
             requester_ref = r.vid, updated_at = now() where id = r.qid;
      continue;
    end if;

    select * into res from public.city_resolve_or_create(
      p_name => v_nm, p_country_id => r.cid, p_region_hint => v_hand.region,
      p_lat => r.lat, p_lng => r.lng, p_source_slug => 'city-resolve-queue',
      p_allow_create => false, p_actor => 'drain');

    -- Same 30 km guard as the drain: "Augst" matched Aeugst am Albis 65 km away.
    if res.city_id is not null and exists (
         select 1 from public.cities c where c.id = res.city_id and c.latitude is not null
            and public.haversine_m(r.lat, r.lng, c.latitude, c.longitude) > 30000) then
      res.city_id := null; res.match_type := 'too_far'; res.reason := 'match_too_far';
    end if;

    if res.city_id is not null then
      v_city := res.city_id; n_matched := n_matched + 1;
    elsif res.match_type = 'geo_proximity' then
      v_cand := res.candidates -> 0 ->> 'name';
      v_text := lower(extensions.unaccent('extensions.unaccent'::regdictionary, r.vtext));
      if v_hand.action = 'candidate'
         or (v_hand.action is null and extensions.similarity(
               lower(extensions.unaccent('extensions.unaccent'::regdictionary, v_nm)),
               lower(extensions.unaccent('extensions.unaccent'::regdictionary, v_cand))) >= 0.5) then
        v_city := (res.candidates -> 0 ->> 'city_id')::uuid; n_similar := n_similar + 1;
      elsif v_hand.action = 'create'
         or v_text like '%' || lower(extensions.unaccent('extensions.unaccent'::regdictionary, v_nm)) || '%' then
        v_city := null;  -- create below
      else
        if v_pass = 2 then
          raise notice 'city_resolve_queue %: % [%] unclassified, left parked', r.qid, r.raw, r.cc;
          n_left := n_left + 1;
        end if;
        continue;
      end if;
    elsif v_hand.action = 'create' and res.reason in ('create_not_allowed', 'match_too_far') then
      v_city := null;  -- nothing usable near: create below
    else
      if v_pass = 2 then
        raise notice 'city_resolve_queue %: % [%] refused %, left parked', r.qid, r.raw, r.cc, res.reason;
        n_left := n_left + 1;
      end if;
      continue;
    end if;

    if v_city is null then
      -- Mirrors city_resolve_or_create's own insert; its < 2 km proximity
      -- refusal is what is being overridden, on the evidence above.
      insert into public.cities
        (name, country_id, region_name, region_code, latitude, longitude, data_source,
         last_synced_at, last_refreshed_at, created_at, updated_at, field_provenance, seo_indexable)
      values
        (v_nm, r.cid, v_hand.region,
         case when v_hand.region is not null then public.resolve_region_code(r.cc, v_hand.region) end,
         r.lat, r.lng, 'city-resolve-queue', now(), now(), now(), now(),
         jsonb_build_object('city_resolve', jsonb_build_object(
           'action', 'created', 'source', 'city-resolve-queue', 'actor', 'migration',
           'evidence', 'geocoder name + venue address', 'queue_id', r.qid, 'at', now())),
         false)
      returning id into v_city;
      n_created := n_created + 1;
    end if;

    update public.city_resolve_queue
       set state = 'resolved', last_error = null, requester_ref = r.vid, updated_at = now()
     where id = r.qid;
    update public.venues set city_id = v_city where id = r.vid and city_id is null;
    if found then n_venues := n_venues + 1; end if;
  end loop;
  end loop;

  -- Personality rows. Four name a real city; the rest name a country, a US
  -- state, a province or a county (or the person already has a city).
  for r in
    select q.id qid, q.personality_id pid, x.city_name, x.cc, x.region, x.lat, x.lng
      from public.city_resolve_queue q
      join public.personalities p on p.id = q.personality_id
      join (values
        ('Gloria Gaynor',  'Newark',      'US', 'New Jersey', null::numeric, null::numeric),
        ('Juliette Gréco', 'Montpellier', 'FR', null,         null,          null),
        ('Danica Roem',    'Manassas',    'US', 'Virginia',   38.7509,       -77.4753),
        ('Ginger Minj',    'Leesburg',    'US', 'Florida',    28.8108,       -81.8779)
      ) x(person, city_name, cc, region, lat, lng) on x.person = p.name
     where q.state = 'data_unavailable'
  loop
    select * into res from public.city_resolve_or_create(
      p_name => r.city_name, p_country_code => r.cc, p_region_hint => r.region,
      p_lat => r.lat, p_lng => r.lng, p_source_slug => 'city-resolve-queue', p_actor => 'admin');
    if res.city_id is null then
      raise notice 'personality row %: % refused %, left parked', r.qid, r.city_name, res.reason;
      continue;
    end if;
    update public.city_resolve_queue set state = 'resolved', last_error = null, updated_at = now() where id = r.qid;
    update public.personalities set city_id = res.city_id where id = r.pid and city_id is null;
    n_pers := n_pers + 1;
  end loop;

  update public.city_resolve_queue q
     set state = 'closed',
         last_error = case when exists (select 1 from public.personalities p
                                         where p.id = q.personality_id and p.city_id is not null)
                           then 'already_linked' else 'birthplace_not_a_city' end,
         updated_at = now()
   where q.state = 'data_unavailable'
     and coalesce(q.requester, 'personality') = 'personality';

  raise notice 'city_resolve_queue one-shot: closed % venue rows, matched %, similar %, created % cities, linked % venues, % personality rows resolved, % left',
    n_closed, n_matched, n_similar, n_created, n_venues, n_pers, n_left;
end $oneshot$;

do $verify$
declare v_src text := regexp_replace(pg_get_functiondef('public.run_city_resolve_drain(integer)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
begin
  if position('geo_country_at' in v_src) = 0 or position('match_kind = ''contains''' in v_src) = 0 then
    raise exception 'P1 failed: drain does not derive a country from contained coordinates';
  end if;
  if position('p_allow_create' in v_src) = 0 then
    raise exception 'P2 failed: drain does not restrict creation';
  end if;
  if position('missing_input:no_country' in v_src) = 0 then
    raise exception 'P3 failed: drain retries rows it can never decide';
  end if;
  if position('UPDATE public.venues v' in v_src) = 0 then
    raise exception 'P4 failed: drain does not link the requesting venue';
  end if;
  if position(E'min(updated_at)) / 3600)::int, 0)\n        FROM public.city_resolve_queue'
              in regexp_replace(pg_get_functiondef('public.pipeline_hygiene_stats()'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise notice 'P5: resolve queue age still keyed on created_at (anchor drifted)';
  end if;
  -- A created city must sit in its venue's country.
  if exists (select 1 from public.cities c
              join public.city_resolve_queue q on q.id::text = c.field_provenance->'city_resolve'->>'queue_id'
              join public.venues v on v.id = q.requester_ref
             where c.data_source = 'city-resolve-queue' and c.country_id is distinct from v.country_id) then
    raise exception 'P6 failed: a created city disagrees with its venue''s country';
  end if;
end $verify$;
