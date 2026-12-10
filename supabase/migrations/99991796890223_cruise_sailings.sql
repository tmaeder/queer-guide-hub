-- Cruises as events: one `events` row per sailing (event_type 'cruise',
-- anchored at the departure port) plus two satellite tables for what an event
-- row cannot hold — ship, operator, sailing type, audience, nights, region,
-- booking status, and the ordered list of ports and sea days.
--
-- WHY SATELLITES AND NOT A NEW ENTITY. Every sailing has fixed dates, so the
-- calendar, search_events, favourites, add-to-trip, city pages and the safety
-- layer all work unchanged. ~100-150 queer sailings a year do not justify a
-- separate entity with its own search, RLS, sitemap and crawler page.
--
-- WHY THE LIST KEYS ON A cruise_sailings ROW, NOT ON event_type. Measured
-- 2026-12-10: of 140 events typed 'cruise', ~15 are real multi-day voyages;
-- the rest are boat parties and bar nights mis-filed from the word "cruising".
-- A sailing is what an admin has described here, not what a regex guessed.
--
-- SAFETY: WARN, DO NOT GATE (product decision). events.safety_gated stays
-- driven by the departure port, as for any event. Ports in criminalizing
-- countries are reported per port through cruise_country_risk(), which calls
-- the existing gate predicate location_is_high_risk() rather than
-- re-deriving it, so the warning and the gate cannot disagree.
--
-- NO FK ON city_id. The geo P2 rollback left cities.id with no inbound FKs by
-- design (geo spine); readers follow cities.duplicate_of_id to the survivor.

begin;

-- ===== 1. Tables =====

create table if not exists public.cruise_sailings (
  event_id          uuid primary key references public.events(id) on delete cascade,
  organization_id   uuid references public.organizations(id) on delete set null,
  ship_name         text,
  cruise_line       text,
  sailing_type      text not null
    check (sailing_type in ('full_charter', 'hosted_group', 'river_charter', 'river_group', 'small_ship')),
  crowd             text not null
    check (crowd in ('mostly_men', 'women', 'bears', 'mixed', 'families', 'mature_men')),
  nights            smallint check (nights between 1 and 120),
  return_city_id    uuid,
  region            text not null
    check (region in ('caribbean', 'mexico_central_america', 'south_america', 'north_america',
                      'alaska', 'northern_europe', 'mediterranean', 'river_europe', 'river_other',
                      'asia', 'australia_new_zealand', 'south_pacific', 'africa_middle_east',
                      'antarctica', 'transoceanic', 'other')),
  booking_status    text not null default 'on_sale'
    check (booking_status in ('on_sale', 'limited', 'sold_out', 'waitlist')),
  status_checked_at timestamptz,
  price_includes    text[] not null default '{}'
    check (price_includes <@ array['taxes', 'port_fees', 'gratuities', 'drinks', 'wifi']::text[]),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

comment on table public.cruise_sailings is
  'One row per cruise sailing, 1:1 with an events row (event_type cruise). The events row is anchored at the departure port; ports live in cruise_ports.';
comment on column public.cruise_sailings.return_city_id is
  'Disembarkation city. NULL means a round trip from the departure port (events.city_id).';
comment on column public.cruise_sailings.status_checked_at is
  'When booking_status was last confirmed against the operator. Shown as "as of"; status goes stale fast.';

create index if not exists cruise_sailings_by_org on public.cruise_sailings (organization_id);
create index if not exists cruise_sailings_by_region on public.cruise_sailings (region);

create table if not exists public.cruise_ports (
  id           uuid primary key default gen_random_uuid(),
  event_id     uuid not null references public.cruise_sailings(event_id) on delete cascade,
  seq     smallint not null check (seq >= 1),
  day_number   smallint not null check (day_number >= 1),
  port_date    date,
  is_sea_day   boolean not null default false,
  city_id      uuid,
  arrive_time  time,
  depart_time  time,
  is_overnight boolean not null default false,
  status       text not null default 'scheduled'
    check (status in ('scheduled', 'cancelled', 'substituted')),
  note         text check (char_length(note) <= 500),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  -- A sea day has no port; every other row names one.
  constraint cruise_ports_sea_day_has_no_city check (is_sea_day = (city_id is null)),
  constraint cruise_ports_position_unique unique (event_id, seq)
);

comment on table public.cruise_ports is
  'Ordered itinerary of a sailing: one row per port call or sea day. Sea days are explicit rows. status lets a refused port stay visible as cancelled/substituted.';

-- ===== 2. RLS + grants =====
-- public-schema default privileges grant anon/authenticated write on new
-- relations; revoke first, then grant read (and admin write via policy).
alter table public.cruise_sailings enable row level security;
alter table public.cruise_ports enable row level security;

-- Satellite RLS repeats the parent predicate: events RLS applies inside the
-- subquery, so a gated sailing disappears for anon along with its event.
drop policy if exists cruise_sailings_public_read on public.cruise_sailings;
create policy cruise_sailings_public_read on public.cruise_sailings
  for select using (exists (select 1 from public.events e
                            where e.id = event_id and e.duplicate_of_id is null));
drop policy if exists cruise_sailings_admin_all on public.cruise_sailings;
create policy cruise_sailings_admin_all on public.cruise_sailings
  for all using (public.has_role_jwt('admin')) with check (public.has_role_jwt('admin'));

drop policy if exists cruise_ports_public_read on public.cruise_ports;
create policy cruise_ports_public_read on public.cruise_ports
  for select using (exists (select 1 from public.events e
                            where e.id = event_id and e.duplicate_of_id is null));
drop policy if exists cruise_ports_admin_all on public.cruise_ports;
create policy cruise_ports_admin_all on public.cruise_ports
  for all using (public.has_role_jwt('admin')) with check (public.has_role_jwt('admin'));

revoke all on table public.cruise_sailings from anon, authenticated;
revoke all on table public.cruise_ports from anon, authenticated;
grant select on table public.cruise_sailings to anon, authenticated;
grant select on table public.cruise_ports to anon, authenticated;
grant insert, update, delete on table public.cruise_sailings to authenticated;
grant insert, update, delete on table public.cruise_ports to authenticated;

-- ===== 3. Country risk for a port =====
-- DEFINER so anon can ask about a country's LAW without SELECT on the geo
-- spine tables location_is_high_risk() reads. It returns country-level public
-- legal facts only, never entity rows.
create or replace function public.cruise_country_risk(p_country_id uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $fn$
  select case when co.id is null then null else jsonb_build_object(
    'high_risk',     coalesce(public.location_is_high_risk(co.id, null), false),
    'criminalized',  coalesce((co.lgbti_criminalization->>'legal') = 'false', false),
    'death_penalty', public.death_penalty_risk(co.lgbti_criminalization)
  ) end
  from (select 1) one
  left join public.countries co on co.id = p_country_id;
$fn$;

comment on function public.cruise_country_risk(uuid) is
  'Per-port legal risk for a cruise itinerary: {high_risk, criminalized, death_penalty: confirmed|possible|none}. high_risk IS location_is_high_risk(), the safety-layer gate, so the warning and the gate cannot disagree.';

revoke all on function public.cruise_country_risk(uuid) from public;
grant execute on function public.cruise_country_risk(uuid) to anon, authenticated, service_role;

-- ===== 4. Detail RPC =====
-- INVOKER: RLS on events, cruise_sailings and cruise_ports decides visibility.
-- Returns NULL when the caller cannot see the sailing.
create or replace function public.get_cruise_sailing(p_event_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path to 'public'
as $fn$
  select jsonb_build_object(
    'event_id',          s.event_id,
    'ship_name',         s.ship_name,
    'cruise_line',       s.cruise_line,
    'sailing_type',      s.sailing_type,
    'crowd',             s.crowd,
    'nights',            s.nights,
    'region',            s.region,
    'booking_status',    s.booking_status,
    'status_checked_at', s.status_checked_at,
    'price_includes',    to_jsonb(s.price_includes),
    'organization',      case when o.id is null then null
                              else jsonb_build_object('id', o.id, 'name', o.name, 'slug', o.slug) end,
    'return_city',       case when rc.id is null then null
                              else jsonb_build_object('id', rc.id, 'name', rc.name, 'slug', rc.slug) end,
    'ports', coalesce((
      select jsonb_agg(jsonb_build_object(
               'seq',     p.seq,
               'day_number',   p.day_number,
               'port_date',    p.port_date,
               'is_sea_day',   p.is_sea_day,
               'arrive_time',  p.arrive_time,
               'depart_time',  p.depart_time,
               'is_overnight', p.is_overnight,
               'status',       p.status,
               'note',         p.note,
               'city',         case when pc.id is null then null else jsonb_build_object(
                                 'id', pc.id, 'name', pc.name, 'slug', pc.slug,
                                 'latitude', pc.latitude, 'longitude', pc.longitude) end,
               'country',      case when co.id is null then null else jsonb_build_object(
                                 'id', co.id, 'name', co.name, 'code', co.code, 'slug', co.slug) end,
               'risk',         public.cruise_country_risk(co.id))
             order by p.seq)
      from public.cruise_ports p
      left join public.cities c0 on c0.id = p.city_id
      left join public.cities pc on pc.id = coalesce(c0.duplicate_of_id, c0.id)
      left join public.countries co on co.id = pc.country_id
      where p.event_id = s.event_id), '[]'::jsonb)
  )
  from public.cruise_sailings s
  join public.events e on e.id = s.event_id and e.duplicate_of_id is null
  left join public.organizations o on o.id = s.organization_id and o.duplicate_of_id is null
  left join public.cities rc0 on rc0.id = s.return_city_id
  left join public.cities rc on rc.id = coalesce(rc0.duplicate_of_id, rc0.id)
  where s.event_id = p_event_id;
$fn$;

revoke all on function public.get_cruise_sailing(uuid) from public;
grant execute on function public.get_cruise_sailing(uuid) to anon, authenticated, service_role;

-- ===== 5. List RPC =====
-- Returns jsonb {total, items} rather than RETURNS TABLE: OUT parameters that
-- share a column name raise 42702 at CALL time, not at create time.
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
  p_offset          int     default 0
)
returns jsonb
language sql
stable
security invoker
set search_path to 'public'
as $fn$
  with base as (
    select e.id, e.slug, e.title, e.start_date, e.end_date, e.price_min, e.currency,
           e.ticket_url, e.images, e.city_id,
           s.ship_name, s.cruise_line, s.sailing_type, s.crowd, s.nights, s.region,
           s.booking_status, s.status_checked_at, s.organization_id, s.return_city_id
    from public.cruise_sailings s
    join public.events e on e.id = s.event_id
    where e.duplicate_of_id is null
      and e.status in ('active', 'postponed', 'completed')
      and (p_from is null or coalesce(e.end_date, e.start_date) >= p_from)
      and (p_to is null or e.start_date < (p_to + 1))
      and (p_region is null or s.region = p_region)
      and (p_sailing_type is null or s.sailing_type = p_sailing_type)
      and (p_crowd is null or s.crowd = p_crowd)
      and (p_organization_id is null or s.organization_id = p_organization_id)
      and (p_min_nights is null or s.nights >= p_min_nights)
      and (p_max_nights is null or s.nights <= p_max_nights)
      and (not coalesce(p_hide_sold_out, false) or s.booking_status not in ('sold_out', 'waitlist'))
  ),
  page as (
    select * from base
    order by start_date, id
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
             order by b.start_date, b.id)
      from page b), '[]'::jsonb)
  );
$fn$;

revoke all on function public.list_cruises(date, date, text, text, text, uuid, int, int, boolean, int, int) from public;
grant execute on function public.list_cruises(date, date, text, text, text, uuid, int, int, boolean, int, int)
  to anon, authenticated, service_role;

-- ===== 6. Postconditions =====
do $verify$
declare
  v_res jsonb;
  v_de  uuid;
  v_ng  uuid;
begin
  -- P1: RLS on, anon can read and cannot write.
  if not (select relrowsecurity from pg_class where oid = 'public.cruise_sailings'::regclass)
     or not (select relrowsecurity from pg_class where oid = 'public.cruise_ports'::regclass) then
    raise exception 'P1 failed: RLS is not enabled on the cruise tables';
  end if;
  if not has_table_privilege('anon', 'public.cruise_sailings', 'select')
     or has_table_privilege('anon', 'public.cruise_sailings', 'insert')
     or has_table_privilege('anon', 'public.cruise_ports', 'insert')
     or has_table_privilege('anon', 'public.cruise_ports', 'update') then
    raise exception 'P1 failed: anon grants on the cruise tables are wrong';
  end if;

  -- P2: both RPCs EXECUTE. Planning errors (ambiguous columns, missing
  -- functions) surface at call time, not at create time.
  v_res := public.list_cruises();
  if v_res is null or not (v_res ? 'total') or jsonb_typeof(v_res->'items') <> 'array' then
    raise exception 'P2 failed: list_cruises returned %', v_res;
  end if;
  if public.get_cruise_sailing('00000000-0000-0000-0000-000000000000'::uuid) is not null then
    raise exception 'P2 failed: get_cruise_sailing returned a row for a non-existent id';
  end if;

  -- P3: the port warning agrees with the gate on two fixed countries.
  select id into v_de from public.countries where code = 'DE' and duplicate_of_id is null limit 1;
  select id into v_ng from public.countries where code = 'NG' and duplicate_of_id is null limit 1;
  if v_de is not null and (public.cruise_country_risk(v_de)->>'high_risk')::boolean then
    raise exception 'P3 failed: Germany reads as high risk';
  end if;
  if v_ng is not null and not (public.cruise_country_risk(v_ng)->>'high_risk')::boolean then
    raise exception 'P3 failed: Nigeria does not read as high risk';
  end if;
  if public.cruise_country_risk(null) is not null then
    raise exception 'P3 failed: a sea day (no country) must have no risk object';
  end if;
end
$verify$;

commit;
