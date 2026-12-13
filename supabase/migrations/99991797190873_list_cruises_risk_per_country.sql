-- list_cruises timed out after the 2027/2028 cruise import.
--
-- With ~120 sailings and ~800 port calls, the public /events/cruises page
-- (50 sailings per request) hit the 8 s statement timeout: measured over
-- PostgREST, 1 sailing 0.26 s, 10 sailings 1.3 s, 30 sailings 2.7 s, 50
-- timed out. The cost was 'high_risk_ports', which called
-- cruise_country_risk() once per port call. It now runs once per distinct
-- country on the page (page_risk), and route and risk read the page's port
-- calls once (page_ports). Output shape and values are unchanged; the risk
-- predicate is still cruise_country_risk(), so the list badge and the
-- detail page's per-port warning cannot disagree.

begin;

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
  ),
  -- Port calls of the sailings on this page, merges followed.
  page_ports as (
    select p.event_id, p.seq, c.name, c.country_id
    from page b
    join public.cruise_ports p on p.event_id = b.id
    join public.cities c0 on c0.id = p.city_id
    join public.cities c on c.id = coalesce(c0.duplicate_of_id, c0.id)
    where not p.is_sea_day and p.status <> 'cancelled'
  ),
  -- The country check once per country on the page, not once per port:
  -- per port it cost ~0.1 s per sailing and a 50-sailing page passed the
  -- 8 s statement timeout. Same predicate (cruise_country_risk), so the
  -- count cannot disagree with the per-port warning on the detail page.
  page_risk as (
    select x.country_id,
           coalesce((public.cruise_country_risk(x.country_id)->>'high_risk')::boolean, false) as high_risk
    from (select distinct country_id from page_ports where country_id is not null) x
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
               'route',             (select coalesce(jsonb_agg(pp.name order by pp.seq), '[]'::jsonb)
                                       from page_ports pp
                                      where pp.event_id = b.id),
               'high_risk_ports',   (select count(*)
                                       from page_ports pp
                                       join page_risk r on r.country_id = pp.country_id
                                      where pp.event_id = b.id and r.high_risk))
             order by b.rn)
      from page b), '[]'::jsonb)
  );
$fn$;

revoke all on function public.list_cruises(date, date, text, text, text, uuid, int, int, boolean, int, int, boolean, text) from public;
grant execute on function public.list_cruises(date, date, text, text, text, uuid, int, int, boolean, int, int, boolean, text)
  to anon, authenticated, service_role;

do $verify$
declare
  -- comments stripped: the body's own comments name cruise_country_risk
  v_src text := regexp_replace(pg_get_functiondef(
    'public.list_cruises(date, date, text, text, text, uuid, int, int, boolean, int, int, boolean, text)'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');
begin
  if position('page_risk' in v_src) = 0 then
    raise exception 'list_cruises: per-country risk CTE missing';
  end if;
  -- the per-port call must be gone from the item builder
  if v_src ~ 'where p\.event_id = b\.id[^)]*cruise_country_risk' then
    raise exception 'list_cruises: cruise_country_risk still called per port';
  end if;
  perform public.list_cruises(p_limit => 50);
end
$verify$;

commit;
