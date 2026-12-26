-- city_resolve_or_create: a NAME match far from the caller's coordinates is
-- refused, not returned.
--
-- Repro (2026-12-25): 'Augst', CH, 47.5345/7.7186 (Basel-Landschaft) matched
-- Aeugst am Albis (Zurich) through the alias arm at confidence 0.95, 65 km away.
-- The only coordinate test on a name hit was city_location_evidence_matches,
-- whose bound is 500 km. That bound is right for arm (a), a Wikidata QID, where
-- identity is already proven and the coordinates only catch a gross error. A
-- name proves nothing about which place is meant, so 500 km lets every namesake
-- and every bad alias through. PR #7257 put a 30 km guard into the
-- city_resolve_queue drain only; backfill-venue-cities, resolve-or-create-city,
-- venue-import-helpers, commit_city_staging_item and the CMS editor all call
-- this function and stayed exposed. The guard now lives here, once.
--
-- Bound, measured over 98,370 live venues linked to a live city, both with
-- coordinates (venue -> its city centroid): p50 0 km, p90 4.5, p95 7.5,
-- p99 22.2, p99.5 36.2. Restricted to venues whose own city text has the
-- city's canonical key (i.e. the link a name match would produce): p99 20.6,
-- p99.5 32.0. The 30-100 km band was read by hand and is mostly wrong links,
-- not far-flung correct ones: Varese -> Milan, Sheffield -> Leeds,
-- Blackpool -> Liverpool, Nordhorn (DE) -> Amsterdam, Hammond IN -> Chicago,
-- Grangemouth -> Edinburgh, Krabi -> Phuket. The correct links in it are venue
-- coordinates that fell back to a municipality centroid (7 "Kaohsiung City"
-- venues on one point 57 km out, Rio at 31-48 km) and a few suburbs. Alias
-- links alone (1,402): p99 26.2 km, 12 beyond 50 km. 30 km keeps the measured
-- correct mass and matches the drain's guard; a refusal is recoverable, a
-- wrong city_id is not.
--
-- Scope: arms (c) canonical_key, (d) name_country, (e) name_normalized,
-- (f) alias and (g) postal_code. (a) QID and (b) the source's own id keep the
-- 500 km evidence check only. No coordinates on either side = no veto (absence
-- of evidence is not disagreement). Refusal, never fall-through to create: a
-- far match is as likely a mis-placed caller as a missing city, and creating
-- would mint a duplicate of the first.
-- functiondef-assert-ok: every assertion reads a comment-stripped copy; the raw
-- body is fetched only to be patched and executed, so its comments survive.
set local lock_timeout = '5s';

do $patch$
declare
  sig constant regprocedure := 'public.city_resolve_or_create(text,uuid,text,text,numeric,numeric,text,text,text,boolean,text,text,uuid,text)'::regprocedure;
  d text;
  s text;
  anchor constant text := $a$      RETURN QUERY SELECT NULL::uuid,'refused',v_mt,0::numeric,'city_coordinate_or_country_conflict',NULL::jsonb; RETURN;
    END IF;
$a$;
  guard constant text := $g$    IF v_mt IN ('canonical_key','name_country','name_normalized','alias','postal_code')
       AND p_lat IS NOT NULL AND p_lng IS NOT NULL THEN
      SELECT public.haversine_m(p_lat, p_lng, c.latitude::numeric, c.longitude::numeric) INTO v_name_dm
        FROM public.cities c
       WHERE c.id = v_hit AND c.latitude IS NOT NULL AND c.longitude IS NOT NULL;
      IF v_name_dm > 30000 THEN
        RETURN QUERY SELECT NULL::uuid, 'refused', v_mt, 0::numeric, 'name_match_too_far',
          jsonb_build_object('city_id', v_hit, 'distance_m', round(v_name_dm)::int, 'max_m', 30000);
        RETURN;
      END IF;
    END IF;
$g$;
begin
  -- Assertions run on a comment-stripped copy; the executed body keeps its comments.
  s := regexp_replace(pg_get_functiondef(sig), '--[^' || chr(10) || ']*', '', 'g');
  if position('name_match_too_far' in s) > 0 then
    raise notice 'city_resolve_or_create already carries the name-distance guard; skipping';
    return;
  end if;
  if (length(s) - length(replace(s, anchor, ''))) / length(anchor) <> 1 then
    raise exception 'city_resolve_or_create: name-hit refusal anchor not found exactly once';
  end if;
  if position('  v_overseas    text;' in s) = 0 then
    raise exception 'city_resolve_or_create: declare anchor not found';
  end if;
  d := pg_get_functiondef(sig);
  d := replace(d, anchor, anchor || guard);
  d := replace(d, '  v_overseas    text;', '  v_overseas    text;' || chr(10) || '  v_name_dm     double precision;');
  execute d;
end
$patch$;

do $verify$
declare r record; p record;
begin
  if position('name_match_too_far' in regexp_replace(pg_get_functiondef(
       'public.city_resolve_or_create(text,uuid,text,text,numeric,numeric,text,text,text,boolean,text,text,uuid,text)'::regprocedure),
       '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'P1 failed: guard not installed';
  end if;
  -- Behavioural probe, derived from the data rather than one named place: the
  -- Augst repro itself stopped being a refusal once the city_resolve_queue
  -- one-shot (99991798237543) created a real Augst row. Take an alias that is
  -- the only city with that key in its country and matches no city name there,
  -- and ask for it from another city of the same country 60-200 km away. A
  -- schema-only CI database has no such pair and skips the probe.
  select a.alias, co.code, d.latitude::numeric lat, d.longitude::numeric lng into p
    from public.city_aliases a
    join public.cities c on c.id = a.city_id and c.duplicate_of_id is null and c.latitude is not null
    join public.countries co on co.id = c.country_id
    join public.cities d on d.country_id = c.country_id and d.duplicate_of_id is null and d.latitude is not null
   where length(a.alias_key) >= 4
     and a.alias ~ '^[A-Za-z ]+$'
     and not exists (select 1 from public.cities x where x.country_id = c.country_id
                      and (x.canonical_key = a.alias_key or lower(x.name) = lower(a.alias)
                           or x.name_normalized = public.normalize_name(a.alias)))
     and not exists (select 1 from public.city_aliases b join public.cities y on y.id = b.city_id
                      where b.alias_key = a.alias_key and y.country_id = c.country_id and b.city_id <> a.city_id)
     and public.haversine_m(d.latitude::numeric, d.longitude::numeric, c.latitude::numeric, c.longitude::numeric)
         between 60000 and 200000
   order by a.alias_key, d.id
   limit 1;
  if found then
    select * into r from public.city_resolve_or_create(p_name => p.alias, p_country_code => p.code,
      p_lat => p.lat, p_lng => p.lng, p_source_slug => 'migration-verify', p_allow_create => false, p_actor => 'migration');
    if r.action <> 'refused' or r.reason is distinct from 'name_match_too_far' then
      raise exception 'P2 failed: alias % (%) resolved from > 60 km (% / %)', p.alias, p.code, r.action, r.reason;
    end if;
  end if;
end
$verify$;
