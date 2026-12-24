-- event_url_key as plpgsql, and called once per URL.
--
-- The SQL version (two CTEs) cannot be inlined and was re-planned per call: ~2 ms per URL,
-- 18 s for one month of past events (9,278 source URLs). As plpgsql (cached plan) the same
-- 9,278 URLs take ~2.7 s with identical keys (0 mismatches, measured 2026-12-24 on prod).
-- event_shared_url_pairs called it twice per URL (select list + WHERE); now once.
--
-- Also: two rows both stamped 00:00 UTC no longer count as the same instant. Over the
-- past part of 2026 the rule found 9 auto pairs; the one wrong pair was two different
-- Chicago Market Days events on one umbrella page, both date-only (00:00).

create or replace function api_private.event_url_key(p_url text)
returns text language plpgsql immutable parallel safe set search_path = '' as $$
declare
  nu text;
  id text;
begin
  nu := rtrim(regexp_replace(lower(split_part(split_part(btrim(coalesce(p_url, '')), '?', 1), '#', 1)),
                             '^https?://(www\.)?', ''), '/');
  if position('/' in nu) = 0 then return null; end if;
  id := substring(nu from '[-/_](\d{5,})(?:\.html?)?$');
  if id is not null then
    if id ~ '^20\d{6}$' then return null; end if;
    return split_part(nu, '/', 1) || '#' || id;
  end if;
  if length(substr(nu, position('/' in nu) + 1)) <= 3 then return null; end if;
  return nu;
end $$;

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
     where not exists (select 1 from url_pairs up where up.a_id = a.id and up.b_id = b.id)
  ), cand as (
    select p.a_id, p.b_id, p.k,
           -- two midnight stamps are a date with no time, not the same instant (as in the main sweep)
           a.start_date = b.start_date
             and (a.start_date at time zone 'UTC')::time <> time '00:00' same_start, a.fp, b.fp bfp,
           -- the later start falls inside the earlier row's own span (a party and its late part)
           case when a.start_date < b.start_date then b.start_date < a.end_date
                else a.start_date < b.end_date end later_inside,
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
declare t text;
begin
  if api_private.event_url_key('https://eventfrog.ch/de/p/partys/lgbtiq/boyahkasha-holy-queermas-zuerich-7528164373413523588.html')
       is distinct from 'eventfrog.ch#7528164373413523588'
     or api_private.event_url_key('https://www.petzi.ch/de/events/65236-kulturraum-zentralwascherei-queermess-2026/?x=1')
       is distinct from 'petzi.ch/de/events/65236-kulturraum-zentralwascherei-queermess-2026' then
    raise exception 'P1 failed: one ticket page does not give one key';
  end if;
  t := coalesce(api_private.event_url_key('https://outxout.com/events/day/20270209'), '')
    || coalesce(api_private.event_url_key('https://zentralwaescherei.space/'), '')
    || coalesce(api_private.event_url_key('https://hkpride.net/en'), '');
  if t <> '' then raise exception 'P2 failed: a non-event URL produced key %', t; end if;
end $verify$;
