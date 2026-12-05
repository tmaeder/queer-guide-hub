-- Aggregate narrow event data before fetching one next-event title per city.
-- Neither unbounded title nor event_type is stored in a B-tree tuple.
-- Existing INVOKER signature, RLS, grants and all status semantics remain intact.
set lock_timeout = '1s';
set statement_timeout = '15s';

create index if not exists events_line_station_dates_idx
  on public.events(city_id, start_date) include(safety_gated)
  where city_id is not null and duplicate_of_id is null;
create index if not exists events_line_station_pride_idx
  on public.events(city_id, start_date) include(safety_gated)
  where city_id is not null and duplicate_of_id is null and event_type ilike '%pride%';

create or replace function public.line_station_pool()
returns table (
  id                uuid,
  name              text,
  slug              text,
  image_url         text,
  description       text,
  safety_notes      text,
  editorial_hook    text,
  latitude          double precision,
  longitude         double precision,
  timezone          text,
  population        bigint,
  lgbt_friendly_rating integer,
  country_id        uuid,
  country_name      text,
  country_code      text,
  currency          text,
  equality_score    integer,
  lgbti_criminalization jsonb,
  venue_count       integer,
  nightlife_count   integer,
  sauna_count       integer,
  cafe_count        integer,
  community_count   integer,
  outdoor_count     integer,
  shop_count        integer,
  event_count       integer,
  pride_count       integer,
  next_event_at     timestamptz,
  next_event_title  text,
  event_months      text[],
  village_count     integer,
  village_name      text
)
language sql
stable
security invoker
set search_path = 'public'
as $$
  with v as (
    select v.city_id,
           count(*)::int                                                    as venue_count,
           count(*) filter (where v.category in ('bar', 'club'))::int        as nightlife_count,
           count(*) filter (where v.category = 'sauna')::int                 as sauna_count,
           count(*) filter (where v.category in ('cafe', 'restaurant'))::int as cafe_count,
           count(*) filter (where v.category = 'community_center')::int      as community_count,
           count(*) filter (where v.category = 'outdoor')::int               as outdoor_count,
           count(*) filter (where v.category = 'shop')::int                  as shop_count
    from venues v
    where v.city_id is not null
      and v.duplicate_of_id is null
      and v.closed_at is null
    group by v.city_id
    having count(*) >= 10
  ), e as (
    select totals.city_id, totals.event_count,
           coalesce(prides.pride_count, 0)::int as pride_count,
           totals.next_event_at, next_event.title as next_event_title, totals.event_months
    from (
      select ev.city_id, count(*)::int as event_count, min(ev.start_date) as next_event_at,
             array_agg(distinct to_char(ev.start_date at time zone 'UTC', 'YYYY-MM')) as event_months
      from public.events ev
      where ev.city_id is not null and ev.duplicate_of_id is null and ev.start_date >= now()
      group by ev.city_id
    ) totals
    left join (
      select ev.city_id, count(*)::int as pride_count
      from public.events ev
      where ev.city_id is not null and ev.duplicate_of_id is null and ev.start_date >= now()
        and ev.event_type ilike '%pride%'
      group by ev.city_id
    ) prides on prides.city_id = totals.city_id
    left join lateral (
      select ev.title from public.events ev
      where ev.city_id = totals.city_id and ev.duplicate_of_id is null
        and ev.start_date = totals.next_event_at
      limit 1
    ) next_event on true
  ), q as (
    select qv.city_id,
           count(*)::int                                              as village_count,
           (array_agg(qv.name order by qv.featured desc nulls last))[1] as village_name
    from queer_villages qv
    where qv.city_id is not null
      and qv.duplicate_of_id is null
    group by qv.city_id
  )
  select c.id,
         c.name,
         c.slug,
         c.image_url,
         c.description,
         c.safety_notes,
         c.editorial_hook,
         c.latitude::double precision,
         c.longitude::double precision,
         c.timezone,
         c.population,
         c.lgbt_friendly_rating,
         co.id,
         co.name,
         co.code,
         co.currency,
         co.equality_score,
         co.lgbti_criminalization,
         v.venue_count,
         v.nightlife_count,
         v.sauna_count,
         v.cafe_count,
         v.community_count,
         v.outdoor_count,
         v.shop_count,
         coalesce(e.event_count, 0),
         coalesce(e.pride_count, 0),
         e.next_event_at,
         e.next_event_title,
         e.event_months,
         coalesce(q.village_count, 0),
         q.village_name
  from cities c
  join countries co on co.id = c.country_id
  join v on v.city_id = c.id
  left join e on e.city_id = c.id
  left join q on q.city_id = c.id
  where c.duplicate_of_id is null
    and c.image_url is not null
    and c.description is not null
    and c.safety_notes is not null
    and c.latitude is not null
    and c.longitude is not null;
$$;

reset statement_timeout;
reset lock_timeout;
