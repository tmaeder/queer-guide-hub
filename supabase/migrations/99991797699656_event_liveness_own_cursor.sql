-- Event liveness checker: own cursor, and retract verdicts it took from listing pages.
--
-- 1. event-liveness-checker ordered its work list by events.last_verified_at.
--    event-corroboration also stamps that column, daily, so the events it
--    touches never became the oldest. Measured 2026-12-19: of 7,844 upcoming
--    events with a link, 6,119 had no liveness probe in 30 days, while 89
--    others were probed 13 times. liveness_checked_at is the checker's own
--    cursor (NULL = never probed, so the backlog goes first).
--
-- 2. 89 active events were marked dead_link because the URL probed was the
--    agendaq.fr listing page they were scraped from, not the event's own page.
--    Each probe also wrote a 'dead' existence signal (1,521 in all). The checker
--    now skips listing-site URLs; here the verdicts and signals already written
--    from a listing URL are retracted. Which URL was probed is read from the
--    checker's own event_quality_signals details.url, not from the event's
--    current columns, which the listing-URL sweep is rewriting.

alter table public.events add column if not exists liveness_checked_at timestamptz;

comment on column public.events.liveness_checked_at is
  'When event-liveness-checker last probed this event (its work-list cursor). '
  'last_verified_at is shared with other engines and cannot order this queue.';

-- A cursor stamp is not a content change.
update public.content_versioned_tables
set ignore_columns = array_append(ignore_columns, 'liveness_checked_at')
where table_name = 'events'
  and not ('liveness_checked_at' = any (ignore_columns));

create temp table _listing_probed on commit drop as
select distinct on (q.event_id) q.event_id
from public.event_quality_signals q
where q.signal_type = 'liveness'
  and q.source = 'event-liveness-checker'
  and q.details ->> 'url' is not null
order by q.event_id, q.created_at desc;

-- keep only events whose LATEST probe hit a listing (or booking) page
delete from _listing_probed lp
where not exists (
  select 1
  from public.event_quality_signals q
  where q.event_id = lp.event_id
    and q.signal_type = 'liveness'
    and q.source = 'event-liveness-checker'
    and q.created_at = (
      select max(q2.created_at) from public.event_quality_signals q2
      where q2.event_id = lp.event_id and q2.signal_type = 'liveness'
        and q2.source = 'event-liveness-checker'
    )
    and coalesce(public.listing_source_kind(q.details ->> 'url'), 'ticketing') <> 'ticketing'
);

delete from public.entity_existence_signals s
using _listing_probed lp
where s.entity_type = 'event'
  and s.entity_id = lp.event_id
  and s.source = 'event-liveness-checker'
  and s.verdict = 'dead';

select set_config('app.actor', 'migration:99991797699656_event_liveness_own_cursor', true);

update public.events e
set liveness_status = 'unknown',
    liveness_checked_at = null
from _listing_probed lp
where e.id = lp.event_id
  and e.liveness_status = 'dead_link';

do $verify$
declare
  v_bad int;
begin
  -- No dead_link verdict may rest on a listing-page probe.
  select count(*) into v_bad
  from public.events e
  join lateral (
    select q.details ->> 'url' as url
    from public.event_quality_signals q
    where q.event_id = e.id and q.signal_type = 'liveness'
      and q.source = 'event-liveness-checker'
    order by q.created_at desc
    limit 1
  ) last on true
  where e.liveness_status = 'dead_link'
    and coalesce(public.listing_source_kind(last.url), 'ticketing') <> 'ticketing';
  if v_bad <> 0 then
    raise exception 'event liveness: % dead_link verdicts still rest on a listing-page probe', v_bad;
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'events' and column_name = 'liveness_checked_at'
  ) then
    raise exception 'event liveness: liveness_checked_at missing';
  end if;
end
$verify$;
