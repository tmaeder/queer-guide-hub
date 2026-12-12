-- list_cruises learns two things: a past mode (the archive on
-- /events/cruises?when=past) and a free-text query.
--
-- PAST MODE. The original function already admitted completed sailings
-- (status in active/postponed/completed) and accepted p_from = null, but it
-- always sorted oldest first, so an archive would open on the oldest sailing
-- on record. p_past selects sailings that have ended before today and sorts
-- them newest first. Default false keeps every existing caller unchanged.
--
-- QUERY. p_q matches the title, the ship, the cruise line, the operator and
-- any port the ship calls at. Port names follow cities.duplicate_of_id to the
-- survivor, as the route summary already does. Trimmed; empty means no
-- query; capped at 100 chars.
--
-- The old 11-arg signature is DROPPED, not overloaded: PostgREST resolves by
-- argument name, and two candidates for a named call raise 42725.
--
-- Still security invoker, so RLS on events decides visibility exactly as
-- before (a safety-gated sailing stays hidden from signed-out readers).

begin;

drop function if exists public.list_cruises(date, date, text, text, text, uuid, int, int, boolean, int, int);

create or replace function public.list_cruises(
  p_from            date    default current_date,
  p_to              date    default null,
  p_region          text    default null,
  p_sailing_type    text    default null,
  p_crowd           text    default null,
  p_organization_id uuid    default null,
  p_min_nights      int     default null,
  p_max_nights      int     default null,
  p_hide_sold_out   boolean default false,
  p_limit           int     default 50,
  p_offset          int     default 0,
  p_past            boolean default false,
  p_q               text    default null
)
returns jsonb
language sql
stable
security invoker
set search_path to 'public'
as $fn$
  with q as (
    select nullif(left(btrim(coalesce(p_q, '')), 100), '') as term,
           coalesce(p_past, false) as past
  ),
  base as (
    select e.id, e.slug, e.title, e.start_date, e.end_date, e.price_min, e.currency,
           e.ticket_url, e.images, e.city_id,
           s.ship_name, s.cruise_line, s.sailing_type, s.crowd, s.nights, s.region,
           s.booking_status, s.status_checked_at, s.organization_id, s.return_city_id
    from public.cruise_sailings s
    join public.events e on e.id = s.event_id
    cross join q
    where e.duplicate_of_id is null
      and e.status in ('active', 'postponed', 'completed')
      and (p_from is null or coalesce(e.end_date, e.start_date) >= p_from)
      and (p_to is null or e.start_date < (p_to + 1))
      and (not q.past or coalesce(e.end_date, e.start_date) < current_date)
      and (p_region is null or s.region = p_region)
      and (p_sailing_type is null or s.sailing_type = p_sailing_type)
      and (p_crowd is null or s.crowd = p_crowd)
      and (p_organization_id is null or s.organization_id = p_organization_id)
      and (p_min_nights is null or s.nights >= p_min_nights)
      and (p_max_nights is null or s.nights <= p_max_nights)
      and (not coalesce(p_hide_sold_out, false) or s.booking_status not in ('sold_out', 'waitlist'))
      and (q.term is null
           or e.title ilike '%' || q.term || '%'
           or s.ship_name ilike '%' || q.term || '%'
           or s.cruise_line ilike '%' || q.term || '%'
           or exists (select 1 from public.organizations o
                       where o.id = s.organization_id and o.name ilike '%' || q.term || '%')
           or exists (select 1
                        from public.cruise_ports p
                        join public.cities c0 on c0.id = p.city_id
                        join public.cities c on c.id = coalesce(c0.duplicate_of_id, c0.id)
                       where p.event_id = e.id and c.name ilike '%' || q.term || '%'))
  ),
  page as (
    select b.*,
           row_number() over (
             order by case when (select past from q) then b.start_date end desc,
                      case when not (select past from q) then b.start_date end asc,
                      b.id
           ) as rn
    from base b
    order by rn
    limit least(greatest(coalesce(p_limit, 50), 1), 200)
    offset greatest(coalesce(p_offset, 0), 0)
  )
  select jsonb_build_object(
    'total', (select count(*) from base),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'event_id',          b.id,
               'slug',              b.slug,
               'title',             b.title,
               'start_date',        b.start_date,
               'end_date',          b.end_date,
               'price_min',         b.price_min,
               'currency',          b.currency,
               'ticket_url',        b.ticket_url,
               'image',             b.images[1],
               'ship_name',         b.ship_name,
               'cruise_line',       b.cruise_line,
               'sailing_type',      b.sailing_type,
               'crowd',             b.crowd,
               'nights',            b.nights,
               'region',            b.region,
               'booking_status',    b.booking_status,
               'status_checked_at', b.status_checked_at,
               'organization',      (select jsonb_build_object('id', o.id, 'name', o.name, 'slug', o.slug)
                                       from public.organizations o
                                      where o.id = b.organization_id and o.duplicate_of_id is null),
               'departure_city',    (select c.name from public.cities c0
                                       join public.cities c on c.id = coalesce(c0.duplicate_of_id, c0.id)
                                      where c0.id = b.city_id),
               'return_city',       (select c.name from public.cities c0
                                       join public.cities c on c.id = coalesce(c0.duplicate_of_id, c0.id)
                                      where c0.id = b.return_city_id),
               'route',             (select coalesce(jsonb_agg(c.name order by p.seq), '[]'::jsonb)
                                       from public.cruise_ports p
                                       join public.cities c0 on c0.id = p.city_id
                                       join public.cities c on c.id = coalesce(c0.duplicate_of_id, c0.id)
                                      where p.event_id = b.id and not p.is_sea_day
                                        and p.status <> 'cancelled'),
               'high_risk_ports',   (select count(*)
                                       from public.cruise_ports p
                                       join public.cities c0 on c0.id = p.city_id
                                       join public.cities c on c.id = coalesce(c0.duplicate_of_id, c0.id)
                                      where p.event_id = b.id and not p.is_sea_day
                                        and p.status <> 'cancelled'
                                        and coalesce((public.cruise_country_risk(c.country_id)->>'high_risk')::boolean, false)))
             order by b.rn)
      from page b), '[]'::jsonb)
  );
$fn$;

revoke all on function public.list_cruises(date, date, text, text, text, uuid, int, int, boolean, int, int, boolean, text) from public;
grant execute on function public.list_cruises(date, date, text, text, text, uuid, int, int, boolean, int, int, boolean, text)
  to anon, authenticated, service_role;

-- ===== Postconditions =====
do $verify$
declare
  v_res   jsonb;
  v_prev  date;
  v_cur   date;
  v_item  jsonb;
begin
  -- P1: exactly one list_cruises remains (no overload for PostgREST to trip on).
  if (select count(*) from pg_proc
       where proname = 'list_cruises' and pronamespace = 'public'::regnamespace) <> 1 then
    raise exception 'P1 failed: list_cruises must have exactly one signature';
  end if;

  -- P2: both modes execute and keep the response shape.
  v_res := public.list_cruises();
  if v_res is null or not (v_res ? 'total') or jsonb_typeof(v_res->'items') <> 'array' then
    raise exception 'P2 failed: upcoming list_cruises returned %', v_res;
  end if;
  v_res := public.list_cruises(p_from => null, p_past => true, p_limit => 200);
  if v_res is null or not (v_res ? 'total') or jsonb_typeof(v_res->'items') <> 'array' then
    raise exception 'P2 failed: past list_cruises returned %', v_res;
  end if;

  -- P3: past mode returns only ended sailings, newest first.
  for v_item in select * from jsonb_array_elements(v_res->'items') loop
    v_cur := (v_item->>'start_date')::date;
    if coalesce((v_item->>'end_date')::date, v_cur) >= current_date then
      raise exception 'P3 failed: past mode returned a sailing that has not ended: %', v_item->>'slug';
    end if;
    if v_prev is not null and v_cur > v_prev then
      raise exception 'P3 failed: past mode is not sorted newest first';
    end if;
    v_prev := v_cur;
  end loop;

  -- P4: a query that cannot match returns nothing; a blank query is no query.
  if (public.list_cruises(p_from => null, p_q => 'zzq-no-such-cruise-9x')->>'total')::int <> 0 then
    raise exception 'P4 failed: a nonsense query matched';
  end if;
  if (public.list_cruises(p_q => '   ')->>'total') is distinct from (public.list_cruises()->>'total') then
    raise exception 'P4 failed: a blank query changed the result';
  end if;

  -- P5: still runs as the caller, still callable by anon.
  if (select prosecdef from pg_proc
       where proname = 'list_cruises' and pronamespace = 'public'::regnamespace) then
    raise exception 'P5 failed: list_cruises must stay security invoker';
  end if;
  if not has_function_privilege('anon',
       'public.list_cruises(date, date, text, text, text, uuid, int, int, boolean, int, int, boolean, text)',
       'execute') then
    raise exception 'P5 failed: anon cannot call list_cruises';
  end if;
end
$verify$;

commit;
