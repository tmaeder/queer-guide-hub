-- /venues?city=<name> matched venues.city with a plain ILIKE, so "Zurich"
-- (how cities.name spells it, and what /going-out, CityDetail, the home city
-- feature and the Pride spotlight put in the link) missed the 446 venues
-- stored as "Zürich": rpc_venues_ranked returned 3 rows against 30 by city id.
-- Also match venues whose city_id is a city of that name (one InitPlan, so
-- no per-row unaccent: that measured ~1.5 s/call against ~0.36 s).
-- Patched in place, both occurrences.
do $patch$
declare
  v_src text;
  v_from constant text := $q$v.city ilike '%' || v_city || '%'$q$;
  v_to constant text :=
    $q$(v.city ilike '%' || v_city || '%' or v.city_id = any(array(select c.id from public.cities c where lower(c.name) = lower(v_city) and c.duplicate_of_id is null)))$q$;
begin
  select pg_get_functiondef(p.oid) into v_src
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'api_private' and p.proname = 'rpc_venues_ranked';

  if v_src is null then
    raise exception 'api_private.rpc_venues_ranked not found';
  end if;
  if position(v_to in v_src) > 0 then
    return; -- already applied
  end if;
  if (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 2 then
    raise exception 'expected the city ILIKE exactly twice in rpc_venues_ranked';
  end if;
  execute replace(v_src, v_from, v_to);
end
$patch$;

do $verify$
declare
  v_n bigint;
begin
  if position('or v.city_id = any(array(select c.id from public.cities c' in pg_get_functiondef(
       'api_private.rpc_venues_ranked'::regproc)) = 0 then
    raise exception 'rpc_venues_ranked city filter not patched';
  end if;
  -- Behavioural check only where the data exists (CI replays schema only).
  if not exists (select 1 from public.venues where city = 'Zürich') then
    return;
  end if;
  select max(total_count) into v_n
  from public.rpc_venues_ranked(null, null, null, '{"city":"Zurich"}'::jsonb);
  if v_n is null or v_n < 10 then
    raise exception 'city text filter still accent-sensitive: Zurich -> %', v_n;
  end if;
end
$verify$;
