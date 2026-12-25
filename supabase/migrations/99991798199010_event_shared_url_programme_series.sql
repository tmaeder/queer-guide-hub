-- Event shared-URL dedup: programme items and series dates are not paired with other rows.
--
-- On 2026-12-25 the review arm had 53 open pairs. 30 had a programme parent or a series_key on
-- one side. 13 of those were programme items of one festival (parent_event_id): Aspen Gay Ski
-- Week "Hot Tub and Pool Soak" / "Always Free Apres Ski" (six days) and two mountain events,
-- the Beyond Darklands "Community & Gear Market" / "Second-hand Gear Market" on three days, "Gearheads Brunch" /
-- "DJ: Ultor & Zakos (Gearheads)", "Weekend Red Room Pass" / "The Red Room".
--
-- Rule: a row with parent_event_id or series_key pairs only with an identical row (same
-- instant, same title fingerprint). That still lets two copies of one programme item merge
-- ("Dawn launch" twice, one Wellington Pride URL). The review arm requires different
-- fingerprints, so it no longer pairs such rows at all.
--
-- No auto arm for same-instant, same-venue, different-title pairs: of the 23 left, 4 are
-- different events (Sidetrack "All Things Britney & Rihanna" / "All Things Gaga", three
-- GayDays Kissimmee programme pairs with no parent link) and 2 are a festival against one of
-- its nights (Masterbeat LA, Toulouse Pride). About 75% precision, so they stay in review.
--
-- The 13 open programme-sibling pairs are closed as rejected (machine_distinct). The 17
-- series-only pairs stay open: most are the same date of one show from two sources (Desert
-- Divas Drag Brunch) and a rejection would block that merge for good.

create or replace function api_private.event_shared_url_pairs(p_from timestamptz default now() - interval '1 day', p_to timestamptz default null)
returns table(a_id uuid, b_id uuid, class text, url_key text)
language sql stable set search_path = '' as $$
  with ev as materialized (
    select e.id, e.title, e.start_date, e.end_date, e.city_id, lower(btrim(e.city)) city, e.venue_id,
           regexp_replace(lower(coalesce(e.venue_name, '')), '[^a-z0-9]', '', 'g') vn,
           api_private.event_title_fingerprint(e.title) fp, e.ticket_url, e.website,
           -- a programme item or one date of a series
           (e.parent_event_id is not null or e.series_key is not null) prog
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
             or (a.vn <> '' and b.vn <> '' and (position(a.vn in b.vn) > 0 or position(b.vn in a.vn) > 0))) venue_same,
           a.prog or b.prog prog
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
       -- a programme item or series date pairs only with an identical row: same instant, same title
       where not (prog and not (coalesce(same_start, false) and fp = bfp))
    ) c
   where class is not null
$$;
revoke all on function api_private.event_shared_url_pairs(timestamptz, timestamptz) from public, anon, authenticated;

update public.dedup_review_queue q
   set status = 'rejected', reviewed_at = now(), decision_kind = 'machine_distinct',
       reviewer_note = 'auto-distinct: programme items of one event (parent_event_id), not duplicates'
 where q.entity_type = 'event' and q.status = 'open' and q.source = 'event_shared_url_dedup'
   and exists (select 1 from public.events e
                where e.id in (q.keep_id, q.drop_id) and e.parent_event_id is not null);

do $verify$
begin
  if position('prog and not (coalesce(same_start, false) and fp = bfp)'
              in regexp_replace(pg_get_functiondef('api_private.event_shared_url_pairs(timestamptz, timestamptz)'::regprocedure),
                                 '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'P1 failed: event_shared_url_pairs lacks the programme/series rule';
  end if;
  if exists (select 1 from public.dedup_review_queue q
              where q.entity_type = 'event' and q.status = 'open' and q.source = 'event_shared_url_dedup'
                and exists (select 1 from public.events e
                             where e.id in (q.keep_id, q.drop_id) and e.parent_event_id is not null)) then
    raise exception 'P2 failed: a programme-sibling pair is still open';
  end if;
end $verify$;
