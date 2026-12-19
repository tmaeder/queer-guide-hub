-- Resolve the event_sources rows stranded on merged-away events.
--
-- Measured on prod 2026-12-19: 15 event_sources rows sit on 13 events whose
-- duplicate_of_id is set. None of those merges has an entity_merge_audit row,
-- a slug redirect, a review-queue row or a search document. They are legacy
-- merges from the April ingest (every source last seen 2026-04-21..26).
--
-- Moving every source onto its survivor is the wrong fix for most of them. 9 of
-- the 13 merges joined events at DIFFERENT instants:
--   * same-day seatings: "Drag Brunch at Hamburger Mary's" 19:00 + 21:30,
--     the West Hollywood brunch at 18:00 / 20:00 / 22:00, RuPaul's Drag Race
--     LIVE 02:00 + 04:30, Milchbar Bern Pride 08:00 + 13:00;
--   * different dates: "Queer Stand Up" Apr 23 vs May 28, "Electric Dreams"
--     Feb 27 vs Dec 31.
-- Separate showtimes are separate events here. Every one of the 50 event pairs
-- a human ever rejected carries that note, the sweep refuses them (the showtime
-- veto), and the 1,650 owner-directed reversals of 2026-10-23 used the same
-- different-instant test. Those 9 are un-merged, which also takes their 11
-- sources back to an event that is live again.
--
-- The other 4 merges are the same event (identical instant, or one side a
-- midnight placeholder on the same date: Darklands, FLINTA-Treff, Bob The Drag
-- Queen, Disney Pride in Concert). Their 4 sources move to the survivor and are
-- logged so the move can be reversed.
--
-- Merges WITH an audit row are never un-merged here: those went through a merge
-- core and are undone with unmerge_entities, which also restores what they
-- reparented. Their sources (none today) still move.

select set_config('app.actor', 'migration:99991797668862_event_sources_stranded_reparent', true);

create table if not exists api_private.event_source_reparent_log (
  source_id uuid primary key,
  from_event_id uuid not null,
  to_event_id uuid not null,
  moved_at timestamptz not null default now()
);
revoke all on api_private.event_source_reparent_log from public, anon, authenticated;

-- 1. Un-merge separate showtimes.
with wrong as (
  select distinct e.id
  from public.event_sources s
  join public.events e on e.id = s.event_id
  join public.events k on k.id = e.duplicate_of_id
  where not exists (select 1 from public.entity_merge_audit a
                    where a.entity_type = 'event' and a.drop_id = e.id)
    and e.start_date is not null and k.start_date is not null
    and e.start_date <> k.start_date
    and not ((e.start_date at time zone 'UTC')::date = (k.start_date at time zone 'UTC')::date
         and ((e.start_date at time zone 'UTC')::time = '00:00'
           or (k.start_date at time zone 'UTC')::time = '00:00'))
)
update public.events e set duplicate_of_id = null from wrong where e.id = wrong.id;

-- 2. Move what is left to the final survivor.
with recursive chain as (
  select s.id sid, s.event_id origin, e.duplicate_of_id nxt, 1 hop
  from public.event_sources s join public.events e on e.id = s.event_id
  where e.duplicate_of_id is not null
  union all
  select c.sid, c.origin, e.duplicate_of_id, c.hop + 1
  from chain c join public.events e on e.id = c.nxt
  where c.nxt is not null and c.hop < 10
), target as (
  select distinct on (c.sid) c.sid, c.origin, p.id survivor
  from chain c join public.events p on p.id = c.nxt
  where p.duplicate_of_id is null
  order by c.sid, c.hop
), logged as (
  insert into api_private.event_source_reparent_log (source_id, from_event_id, to_event_id)
  select sid, origin, survivor from target
  on conflict (source_id) do update set from_event_id = excluded.from_event_id,
    to_event_id = excluded.to_event_id, moved_at = now()
  returning source_id, to_event_id
)
update public.event_sources s set event_id = l.to_event_id
from logged l where s.id = l.source_id;

do $verify$
declare n int;
begin
  select count(*) into n from public.event_sources s
  join public.events e on e.id = s.event_id where e.duplicate_of_id is not null;
  if n <> 0 then
    raise exception 'P1 failed: % event_sources still on merged events', n;
  end if;
end
$verify$;
