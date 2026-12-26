-- run_city_resolve_drain: drop the caller-side 30 km distance guard.
--
-- 99991798237543 (PR #7257) refused a match more than 30 km from the queue
-- row's own coordinates, inside the drain, because city_resolve_or_create's
-- alias arm matched 'Augst' (Basel-Landschaft) to Aeugst am Albis, 65 km away.
-- 99991798280818 (PR #7260) moved that rule into the resolver itself: every
-- name arm now refuses a hit more than 30 km from the caller's coordinates
-- (reason name_match_too_far). The drain passes the same coordinates as p_lat /
-- p_lng and never passes a QID or source id, so the resolver's guard covers
-- every match the drain can get. Two copies of one rule drift; this removes the
-- caller's copy.
--
-- Nothing reads the old 'match_too_far' reason: 0 queue rows carry it, and no
-- code outside the two migrations names it. The 99991798237543 one-shot has
-- already run and is not touched.
--
-- functiondef-assert-ok: every assertion reads a comment-stripped copy; the raw
-- body is fetched only to be patched and executed, so its comments survive.
set local lock_timeout = '5s';

do $patch$
declare
  sig constant regprocedure := 'public.run_city_resolve_drain(integer)'::regprocedure;
  d text;
  s text;
  block constant text := $b$
    -- The alias arm can match far afield ("Augst" -> Aeugst am Albis, 65 km,
    -- confidence 0.95). A match 30 km from the row's own coordinates is not
    -- this place: refuse it rather than link a venue to the wrong town.
    IF res.city_id IS NOT NULL AND r.latitude IS NOT NULL AND EXISTS (
         SELECT 1 FROM public.cities c WHERE c.id = res.city_id AND c.latitude IS NOT NULL
            AND public.haversine_m(r.latitude, r.longitude, c.latitude, c.longitude) > 30000) THEN
      res.city_id := NULL;
      res.reason  := 'match_too_far';
    END IF;
$b$;
begin
  -- The resolver must carry the guard first, or this would reopen the Augst hole.
  if position('name_match_too_far' in regexp_replace(pg_get_functiondef(
       'public.city_resolve_or_create(text,uuid,text,text,numeric,numeric,text,text,text,boolean,text,text,uuid,text)'::regprocedure),
       '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'city_resolve_or_create has no name-distance guard; apply 99991798280818 first';
  end if;

  s := regexp_replace(pg_get_functiondef(sig), '--[^' || chr(10) || ']*', '', 'g');
  if position('match_too_far' in s) = 0 then
    raise notice 'run_city_resolve_drain already has no caller-side distance guard; skipping';
    return;
  end if;
  d := pg_get_functiondef(sig);
  if (length(d) - length(replace(d, block, ''))) / length(block) <> 1 then
    raise exception 'run_city_resolve_drain: distance-guard block not found exactly once';
  end if;
  execute replace(d, block, '');
end
$patch$;

do $verify$
declare s text;
begin
  s := regexp_replace(pg_get_functiondef('public.run_city_resolve_drain(integer)'::regprocedure),
                      '--[^' || chr(10) || ']*', '', 'g');
  if position('match_too_far' in s) > 0 or position('> 30000' in s) > 0 then
    raise exception 'P1 failed: caller-side distance guard still in run_city_resolve_drain';
  end if;
  if position('city_resolve_or_create(' in s) = 0 or position('UPDATE public.venues v' in s) = 0 then
    raise exception 'P2 failed: drain lost its resolve or venue-link step';
  end if;
end
$verify$;
