-- Event shared-URL dedup: two guards found by the history sweep, and a faster review join.
--
-- Sweeping 2021-2026 merged 11 pairs; 2 were wrong and were undone (unmerge_entities) and
-- tombstoned as rejected in dedup_review_queue:
--   * "Brut Market Days Edition Chicago" / "Market Days Northalsted After Hours": both start
--     00:00 (date only). Equal starts fell into the different-start branch because the
--     later-inside test was true for equal starts. Equal starts now only pass through
--     same_start, which already refuses two midnight stamps.
--   * "Dejeuner spectacle" / "Diner spectacle" (12:00 vs 18:45, one cabaret's ticket
--     catalogue page): the earlier row's "span" ran to 2026. Later-inside now needs the
--     earlier row's span to be at most 24 hours.
-- The review arm paired every two events with the same start anywhere; on past windows full
-- of midnight stamps that join exploded. It now also requires the same city and an
-- upcoming start (review rows are only written for upcoming events anyway).

create or replace function api_private.event_shared_url_pairs(p_from timestamptz default now() - interval '1 day', p_to timestamptz default null)
returns table(a_id uuid, b_id uuid, class text, url_key text)
language sql stable set search_path = '' as $$
  with ev as materialized (
    select e.id, e.title, e.start_date, e.end_date, e.city_id, lower(btrim(e.city)) city, e.venue_id,
           regexp_replace(lower(coalesce(e.venue_name, '')), '[^a-z0-9]', '', 'g') vn,
           api_private.event_title_fingerprint(e.title) fp, e.ticket_url, e.website
      from public.events e
     where e.duplicate_of_id is null and e.start_date >= p_from
       and (p_to is null or e.start_date < p_to)
  ), urls as (
    select id, ticket_url u from ev where ticket_url is not null
    union all select id, website from ev where website is not null
    union all select s.event_id, s.source_url from public.event_sources s join ev on ev.id = s.event_id
     where s.source_url is not null
  ), k as materialized (
    select distinct id, k from (select id, api_private.event_url_key(u) k from urls) x where k is not null
  ), kgood as materialized (
    select k.k from k join ev using (id)
     group by k.k
    having count(distinct k.id) between 2 and 4
       and max(ev.start_date) - min(ev.start_date) <= interval '12 hours'
  ), url_pairs as materialized (
    select least(a.id, b.id) a_id, greatest(a.id, b.id) b_id, min(a.k) k
      from k a join kgood g on g.k = a.k join k b on b.k = a.k and b.id <> a.id
     group by 1, 2
  ), tok as materialized (
    select distinct ev.id, t from ev, regexp_split_to_table(lower(ev.title), '[^[:alnum:]]+') t
     where length(t) >= 4 and t !~ '^[0-9]+$'
  ), rtok as materialized (
    select tok.id, tok.t from tok join (select t from tok group by t having count(*) <= 40) r using (t)
  ), pairs as (
    -- auto candidates: a shared URL key
    select up.a_id, up.b_id, up.k from url_pairs up
    union all
    -- review candidates: same instant, no shared URL key
    select a.id, b.id, null::text from ev a join ev b on b.start_date = a.start_date and b.id > a.id
          and (coalesce(a.city_id = b.city_id, false) or a.city = b.city)
     where a.start_date >= now()
       and not exists (select 1 from url_pairs up where up.a_id = a.id and up.b_id = b.id)
  ), cand as (
    select p.a_id, p.b_id, p.k,
           -- two midnight stamps are a date with no time, not the same instant (as in the main sweep)
           a.start_date = b.start_date
             and (a.start_date at time zone 'UTC')::time <> time '00:00' same_start, a.fp, b.fp bfp,
           -- the later start falls inside the earlier row's own span (a party and its late part)
           -- only for different starts, and only inside a span of at most one day
           case when a.start_date < b.start_date then b.start_date < a.end_date and a.end_date - a.start_date <= interval '24 hours'
                when b.start_date < a.start_date then a.start_date < b.end_date and b.end_date - b.start_date <= interval '24 hours'
                else false end later_inside,
           (a.venue_id = b.venue_id
             or (a.vn <> '' and b.vn <> '' and (position(a.vn in b.vn) > 0 or position(b.vn in a.vn) > 0))) venue_same
      from pairs p
      join ev a on a.id = p.a_id
      join ev b on b.id = p.b_id
     where abs(extract(epoch from a.start_date - b.start_date)) <= 43200
       and (coalesce(a.city_id = b.city_id, false) or a.city = b.city)
       and not coalesce(a.venue_id <> b.venue_id, false)
       -- two venue names disagree only when the rows are not linked to the same venue
       and not (not coalesce(a.venue_id = b.venue_id, false)
                and a.vn <> '' and b.vn <> '' and position(a.vn in b.vn) = 0 and position(b.vn in a.vn) = 0)
       and exists (select 1 from rtok x join rtok y on y.t = x.t where x.id = p.a_id and y.id = p.b_id)
  )
  select a_id, b_id, class, k
    from (
      select a_id, b_id, k,
             case
               when k is not null
                    and (same_start
                         or (coalesce(later_inside, false)
                             and fp <> '' and bfp <> '' and fp <> bfp
                             and position(fp in bfp) = 0 and position(bfp in fp) = 0))
                 then 'auto'
               when k is null and same_start and coalesce(venue_same, false) and fp <> bfp
                 then 'review'
             end class
        from cand
    ) c
   where class is not null
$$;
revoke all on function api_private.event_shared_url_pairs(timestamptz, timestamptz) from public, anon, authenticated;

do $verify$
declare d text := regexp_replace(pg_get_functiondef('api_private.event_shared_url_pairs(timestamptz, timestamptz)'::regprocedure), '--[^\n]*', '', 'g');
begin
  if position('else false end later_inside' in d) = 0 or position('interval ''24 hours''' in d) = 0 then
    raise exception 'P1 failed: later_inside guards missing';
  end if;
  if position('where a.start_date >= now()' in d) = 0 then
    raise exception 'P2 failed: review arm not limited to upcoming events';
  end if;
end $verify$;
