-- Save a cruise sailing and its whole itinerary in ONE transaction, for the
-- CMS panel. Two client requests (upsert the sailing, then delete + insert
-- the ports) could leave a sailing with no ports when the second one fails,
-- and the itinerary is the part a reader relies on.
--
-- SECURITY INVOKER: the admin-only RLS policies on cruise_sailings and
-- cruise_ports from 99991796890223 decide who may write. The explicit role
-- check only turns an RLS refusal into a readable error.
--
-- p_sailing keys: organization_id, ship_name, cruise_line, sailing_type,
-- crowd, nights, return_city_id, region, booking_status, status_checked_at,
-- price_includes. p_ports: array of {day_number, port_date, is_sea_day,
-- city_id, arrive_time, depart_time, is_overnight, status, note}; seq is the
-- array order. Table CHECKs validate every value.

begin;

create or replace function public.admin_save_cruise(
  p_event_id uuid,
  p_sailing  jsonb,
  p_ports    jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path to 'public'
as $fn$
declare
  v_ports int;
begin
  if not public.has_role_jwt('admin') then
    raise exception 'admin_save_cruise: admin role required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.events where id = p_event_id) then
    raise exception 'admin_save_cruise: event % not found', p_event_id using errcode = 'P0002';
  end if;
  if jsonb_typeof(coalesce(p_ports, '[]'::jsonb)) <> 'array' then
    raise exception 'admin_save_cruise: p_ports must be an array' using errcode = '22023';
  end if;

  insert into public.cruise_sailings as s (
    event_id, organization_id, ship_name, cruise_line, sailing_type, crowd, nights,
    return_city_id, region, booking_status, status_checked_at, price_includes, updated_at)
  values (
    p_event_id,
    nullif(p_sailing->>'organization_id', '')::uuid,
    nullif(btrim(p_sailing->>'ship_name'), ''),
    nullif(btrim(p_sailing->>'cruise_line'), ''),
    p_sailing->>'sailing_type',
    p_sailing->>'crowd',
    nullif(p_sailing->>'nights', '')::smallint,
    nullif(p_sailing->>'return_city_id', '')::uuid,
    p_sailing->>'region',
    coalesce(nullif(p_sailing->>'booking_status', ''), 'on_sale'),
    nullif(p_sailing->>'status_checked_at', '')::timestamptz,
    coalesce(array(select jsonb_array_elements_text(p_sailing->'price_includes')), '{}'),
    now())
  on conflict (event_id) do update set
    organization_id   = excluded.organization_id,
    ship_name         = excluded.ship_name,
    cruise_line       = excluded.cruise_line,
    sailing_type      = excluded.sailing_type,
    crowd             = excluded.crowd,
    nights            = excluded.nights,
    return_city_id    = excluded.return_city_id,
    region            = excluded.region,
    booking_status    = excluded.booking_status,
    status_checked_at = excluded.status_checked_at,
    price_includes    = excluded.price_includes,
    updated_at        = now();

  delete from public.cruise_ports where event_id = p_event_id;

  insert into public.cruise_ports (
    event_id, seq, day_number, port_date, is_sea_day, city_id, arrive_time, depart_time,
    is_overnight, status, note)
  select p_event_id,
         x.ord::smallint,
         coalesce(nullif(x.p->>'day_number', '')::smallint, x.ord::smallint),
         nullif(x.p->>'port_date', '')::date,
         coalesce((x.p->>'is_sea_day')::boolean, false),
         case when coalesce((x.p->>'is_sea_day')::boolean, false) then null
              else nullif(x.p->>'city_id', '')::uuid end,
         nullif(x.p->>'arrive_time', '')::time,
         nullif(x.p->>'depart_time', '')::time,
         coalesce((x.p->>'is_overnight')::boolean, false),
         coalesce(nullif(x.p->>'status', ''), 'scheduled'),
         nullif(btrim(x.p->>'note'), '')
  from jsonb_array_elements(coalesce(p_ports, '[]'::jsonb)) with ordinality as x(p, ord);
  get diagnostics v_ports = row_count;

  return jsonb_build_object('event_id', p_event_id, 'ports', v_ports);
end
$fn$;

comment on function public.admin_save_cruise(uuid, jsonb, jsonb) is
  'CMS: upsert a cruise_sailings row and replace its cruise_ports in one transaction. Invoker; admin-only RLS decides.';

revoke all on function public.admin_save_cruise(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.admin_save_cruise(uuid, jsonb, jsonb) to authenticated, service_role;

do $verify$
begin
  if has_function_privilege('anon', 'public.admin_save_cruise(uuid, jsonb, jsonb)', 'execute') then
    raise exception 'admin_save_cruise must not be executable by anon';
  end if;
  if (select prosecdef from pg_proc where oid = 'public.admin_save_cruise(uuid, jsonb, jsonb)'::regprocedure) then
    raise exception 'admin_save_cruise must be security invoker so RLS applies';
  end if;
end
$verify$;

commit;
