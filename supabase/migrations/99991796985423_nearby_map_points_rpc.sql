-- Map pins near a detail page: one indexed RPC instead of two full scans.
--
-- useNearbyMapPoints read venues and events with a bounding box through
-- PostgREST. venues/events.latitude and .longitude are NUMERIC, and under
-- row-level security Postgres may only use a caller's filter as an index
-- condition when its operator is LEAKPROOF. numeric_ge / numeric_le are not
-- (float8ge is, which is why hotels never had this problem), so for anon the
-- range predicates ran as a row filter after the RLS check. Measured on prod
-- 2026-12-11 as anon: a Berlin box scanned 9,008 venue rows (280 ms), a
-- Wellington box 120,667 rows (3.2 s). The audit (docs/audits/2026-12-db-load-
-- sync) has the venue pin read at 137,343 calls / 53,451 s over 18.8 days.
-- events had no coordinate index at all.
--
-- The function is SECURITY DEFINER so the box can use the index, and applies
-- the table policies itself, exactly:
--   venues  "Public read access for venues":   NOT safety_gated OR signed in
--           "venues_cruising_authenticated_only" (RESTRICTIVE, anon):
--                                               category IS DISTINCT FROM 'cruising'
--   events  "Events public read access":        NOT safety_gated OR signed in
-- plus the filters the hook already sent for events (active, not ended). A
-- request without a user id is treated as anon, the conservative reading.
-- P1 below compares the function's rows to the RLS-filtered rows as anon, so
-- drift between the two is caught at apply time.
--
-- Hotels (325 rows, float8 coordinates) stay a direct read in the hook.
--
-- The comparison casts the bounds to numeric: comparing a numeric column to a
-- float8 value casts the COLUMN to float8 and loses the index.

do $idx$
declare
  v_attempt int := 0;
begin
  loop
    v_attempt := v_attempt + 1;
    begin
      set local lock_timeout = '2s';
      create index if not exists idx_events_coordinates
        on public.events (latitude, longitude)
        where latitude is not null and longitude is not null;
      exit;
    exception when lock_not_available then
      if v_attempt >= 20 then
        raise exception 'could not lock events to build idx_events_coordinates in 20 attempts; re-run the deploy';
      end if;
      perform pg_sleep(2);
    end;
  end loop;
end
$idx$;

create or replace function public.nearby_map_points(
  p_lat       double precision,
  p_lng       double precision,
  p_radius_km double precision default 3,
  p_per_type  integer default 40
)
returns table (kind text, id uuid, slug text, name text, latitude double precision, longitude double precision)
language sql
stable
security definer
set search_path = ''
as $$
  with b as (
    select
      (p_lat - r / 111.0)::numeric as min_lat,
      (p_lat + r / 111.0)::numeric as max_lat,
      (p_lng - r / (111.0 * greatest(cos(radians(p_lat)), 0.01)))::numeric as min_lng,
      (p_lng + r / (111.0 * greatest(cos(radians(p_lat)), 0.01)))::numeric as max_lng,
      least(greatest(coalesce(p_per_type, 40), 1), 100) as n,
      (select auth.uid()) is not null as signed_in
    from (select least(greatest(coalesce(p_radius_km, 3), 0.1), 25)::double precision as r) rr
    where p_lat between -90 and 90 and p_lng between -180 and 180
  ),
  v as (
    select 'venue'::text, v.id, v.slug, v.name, v.latitude::double precision, v.longitude::double precision
      from public.venues v, b
     where v.latitude between b.min_lat and b.max_lat
       and v.longitude between b.min_lng and b.max_lng
       and (not v.safety_gated or b.signed_in)
       and (b.signed_in or v.category is distinct from 'cruising')
     limit (select n from b)
  ),
  e as (
    select 'event'::text, e.id, e.slug, e.title, e.latitude::double precision, e.longitude::double precision
      from public.events e, b
     where e.latitude between b.min_lat and b.max_lat
       and e.longitude between b.min_lng and b.max_lng
       and (not e.safety_gated or b.signed_in)
       and e.status = 'active'
       and (e.end_date >= now() or (e.end_date is null and e.start_date >= now() - interval '12 hours'))
     limit (select n from b)
  )
  select * from v
  union all
  select * from e
$$;

comment on function public.nearby_map_points(double precision, double precision, double precision, integer) is
  'Venue and event map pins in a box around a point. SECURITY DEFINER so the coordinate index works for anon; applies the venues/events SELECT policies itself (99991796985423).';

revoke all on function public.nearby_map_points(double precision, double precision, double precision, integer) from public;
grant execute on function public.nearby_map_points(double precision, double precision, double precision, integer) to anon, authenticated;

do $verify$
declare
  r       record;
  v_rpc   text[];
  v_rls   text[];
  v_n     int;
  v_total int := 0;
  v_def   text;
  -- db push runs as a login role that SET ROLEs to postgres, so `reset role`
  -- would drop to that login role (no access to schema public). Switch back
  -- to the role we started as instead.
  v_me    text := current_user;
begin
  -- P1. Parity with RLS as anon, at points dense and sparse. The RPC's rows
  -- must equal what anon could read through the table policies.
  for r in select * from (values
    (52.52::float8, 13.405::float8),   -- Berlin
    (40.73, -73.99),                   -- New York
    (-41.29, 174.78),                  -- Wellington
    (0.0, -160.0)                      -- open Pacific: expected empty
  ) t(lat, lng)
  loop
    set local role anon;
    select coalesce(array_agg(kind || ':' || id order by kind || ':' || id), '{}') into v_rpc
      from public.nearby_map_points(r.lat, r.lng, 3, 100);
    select coalesce(array_agg(k order by k), '{}') into v_rls from (
      select 'venue:' || v.id k from public.venues v
       where v.latitude  between (r.lat - 3 / 111.0)::numeric and (r.lat + 3 / 111.0)::numeric
         and v.longitude between (r.lng - 3 / (111.0 * greatest(cos(radians(r.lat)), 0.01)))::numeric
                             and (r.lng + 3 / (111.0 * greatest(cos(radians(r.lat)), 0.01)))::numeric
      union all
      select 'event:' || e.id from public.events e
       where e.latitude  between (r.lat - 3 / 111.0)::numeric and (r.lat + 3 / 111.0)::numeric
         and e.longitude between (r.lng - 3 / (111.0 * greatest(cos(radians(r.lat)), 0.01)))::numeric
                             and (r.lng + 3 / (111.0 * greatest(cos(radians(r.lat)), 0.01)))::numeric
         and e.status = 'active'
         and (e.end_date >= now() or (e.end_date is null and e.start_date >= now() - interval '12 hours'))
    ) x;
    execute format('set local role %I', v_me);
    -- Only compare when neither side hit the per-type cap of 100.
    if cardinality(v_rls) < 100 and v_rpc is distinct from v_rls then
      raise exception 'P1 failed at (%, %): nearby_map_points returned % rows, anon RLS allows % — the RPC no longer matches the table policies',
        r.lat, r.lng, cardinality(v_rpc), cardinality(v_rls);
    end if;
    v_total := v_total + cardinality(v_rpc);
  end loop;
  raise notice 'P1: parity held at 4 points, % rows compared', v_total;

  -- P2. anon and authenticated may execute it; PUBLIC may not.
  if not has_function_privilege('anon', 'public.nearby_map_points(double precision, double precision, double precision, integer)', 'execute') then
    raise exception 'P2 failed: anon cannot execute nearby_map_points';
  end if;
  select count(*) into v_n from pg_proc p, aclexplode(p.proacl) a
   where p.oid = 'public.nearby_map_points(double precision, double precision, double precision, integer)'::regprocedure
     and a.grantee = 0;
  if v_n <> 0 then
    raise exception 'P2 failed: PUBLIC still holds EXECUTE on nearby_map_points';
  end if;

  -- P3. The policy rules are in the body (comment-stripped).
  v_def := regexp_replace(pg_get_functiondef('public.nearby_map_points(double precision, double precision, double precision, integer)'::regprocedure),
                          '--[^' || chr(10) || ']*', '', 'g');
  if (length(v_def) - length(replace(v_def, 'not v.safety_gated or b.signed_in', ''))) = 0
     or (length(v_def) - length(replace(v_def, 'not e.safety_gated or b.signed_in', ''))) = 0
     or (length(v_def) - length(replace(v_def, 'v.category is distinct from ''cruising''', ''))) = 0 then
    raise exception 'P3 failed: nearby_map_points no longer applies the safety_gated / cruising rules';
  end if;
end
$verify$;
