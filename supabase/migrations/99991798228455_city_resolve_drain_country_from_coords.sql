-- city_resolve_queue: 1,624 venue rows parked as data_unavailable / no_country.
--
-- backfill-venue-cities queued every refused venue city WITHOUT its country
-- (it had the code in hand and never passed it), and city_resolve_or_create
-- refuses `no_country` before reading anything else. So the drain retried each
-- row three times with no country and parked it: the outcome was fixed at
-- enqueue. Every one of those rows carries coordinates.
--
-- 1. The drain derives the country from the row's own coordinates
--    (geo_country_at) when the row has no country hint.
-- 2. Non-personality rows retry MATCH-ONLY. A dry run over 200 parked rows
--    matched 64 to existing cities, left 131 ambiguous, and would have CREATED
--    "Derry and Strabane District" -- a district. The venue geocoder decides
--    creation on its own pass with its own name classifier; the queue drain
--    has no such classifier, so it must not mint cities for venues.
-- 3. The parked no_country rows with coordinates go back to pending.
--
-- The producer fix (country passed at enqueue) ships in the same PR, in
-- supabase/functions/backfill-venue-cities/index.ts.

do $patch$
declare
  v_src text := pg_get_functiondef('public.run_city_resolve_drain(integer)'::regprocedure);
  v_old1 text := $o$p_country_id       => r.country_hint_id,$o$;
  v_new1 text := $n$p_country_id       => coalesce(r.country_hint_id,
        (select c.id from public.geo_country_at(r.latitude, r.longitude) g
           join public.countries c on c.code = g.iso_a2 and c.duplicate_of_id is null
          where r.latitude is not null and r.longitude is not null
          limit 1)),$n$;
  v_old2 text := $o$p_actor            => 'drain'$o$;
  v_new2 text := $n$p_allow_create     => (r.personality_id is not null or coalesce(r.requester, 'personality') = 'personality'),
      p_actor            => 'drain'$n$;
begin
  if position('geo_country_at' in v_src) > 0 then
    raise notice 'run_city_resolve_drain already derives the country; skipping patch';
    return;
  end if;
  if (length(v_src) - length(replace(v_src, v_old1, ''))) / length(v_old1) <> 1
     or (length(v_src) - length(replace(v_src, v_old2, ''))) / length(v_old2) <> 1 then
    raise exception 'run_city_resolve_drain: patch anchors not found exactly once';
  end if;
  execute replace(replace(v_src, v_old1, v_new1), v_old2, v_new2);
end $patch$;

-- 4. The "drain is dead" sentinel aged pending rows by created_at, so any
--    legitimate requeue of old rows reads as a dead drain. A live drain stamps
--    updated_at on every attempt; a dead one stamps nothing. Age by that.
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
    raise exception 'pipeline_hygiene_stats: resolve_queue age anchor not found exactly once';
  end if;
  execute replace(v_src, v_old, v_new);
end $patch_stats$;

update public.city_resolve_queue
   set state = 'pending', attempts = 0, last_error = null, updated_at = now()
 where state = 'data_unavailable'
   and last_error = 'no_country'
   and latitude is not null and longitude is not null;

do $verify$
declare v_src text := pg_get_functiondef('public.run_city_resolve_drain(integer)'::regprocedure);
begin
  if position('geo_country_at' in v_src) = 0 then
    raise exception 'P1 failed: drain does not derive a country from coordinates';
  end if;
  if position('p_allow_create' in v_src) = 0 then
    raise exception 'P2 failed: drain does not restrict creation';
  end if;
  if exists (select 1 from public.city_resolve_queue
              where state = 'data_unavailable' and last_error = 'no_country'
                and latitude is not null and longitude is not null) then
    raise exception 'P3 failed: parked no_country rows with coordinates remain';
  end if;
  if position(E'min(updated_at)) / 3600)::int, 0)\n        FROM public.city_resolve_queue'
              in pg_get_functiondef('public.pipeline_hygiene_stats()'::regprocedure)) = 0 then
    raise exception 'P4 failed: resolve queue age still keyed on created_at';
  end if;
end $verify$;
