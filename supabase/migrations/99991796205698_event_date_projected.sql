-- Upcoming events whose only date comes from gayout.com show "Expected <Month YYYY>", not a day.
--
-- gayout publishes next year's editions with last year's date moved forward a year. Measured
-- 2026-12-02: of its 263 events dated 2027+, 134 still use the -2026 image folder, and Pride Pageant
-- New Hope landed on a Sunday (the real event is a Saturday). No organiser page confirmed any of the
-- 8 Pride editions in the review queue.
--
-- seed:clone-from-<year> rows are the same thing done in-house: an edition copied from last year.
--
-- events.date_status: 'confirmed' (default) | 'projected'. An event is projected while it is upcoming
-- and every source it has is a projection. Any other source confirms it (trigger below); an
-- admin can set it back to 'confirmed' in the CMS. Nothing about the event is hidden or deleted.
-- The open edition_calendar_source_check findings on projected events are resolved: the page no
-- longer asserts the unconfirmed day, which was the defect they flagged.
-- events is written constantly; the ADD COLUMN (metadata only) retries on a short lock timeout
-- instead of queueing every reader behind an exclusive lock.
do $c$
declare i int;
begin
 for i in 1..20 loop
  begin
   perform set_config('lock_timeout', '2s', true);
   alter table public.events add column if not exists date_status text not null default 'confirmed'
    constraint events_date_status_check check (date_status in ('confirmed','projected'));
   exit;
  exception when lock_not_available then
   if i = 20 then raise; end if;
   perform pg_sleep(2);
  end;
 end loop;
 perform set_config('lock_timeout', '30s', true);
end $c$;
comment on column public.events.date_status is
 'projected = date comes only from a listing site that rolls last year''s date forward; UI shows the month only.';

create or replace function public.event_source_is_projection(s public.event_sources)
returns boolean language sql immutable set search_path = '' as $$
 select s.source_slug = 'gayout' or s.source_slug like 'seed:clone-from-%'
$$;

-- Any other source arriving on a projected event confirms its date.
create or replace function public.tg_event_source_confirms_date()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
 if not public.event_source_is_projection(new) then
  update public.events set date_status = 'confirmed'
   where id = new.event_id and date_status = 'projected';
 end if;
 return new;
end $$;

drop trigger if exists trg_event_source_confirms_date on public.event_sources;
create trigger trg_event_source_confirms_date after insert on public.event_sources
 for each row execute function public.tg_event_source_confirms_date();

-- A new event committed from projection sources alone starts as projected.
create or replace function public.tg_event_source_marks_projected()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
 if public.event_source_is_projection(new) then
  update public.events e set date_status = 'projected'
   where e.id = new.event_id and e.date_status = 'confirmed' and e.start_date > now()
     and not exists (select 1 from public.event_sources s
                     where s.event_id = e.id and not public.event_source_is_projection(s))
     and e.created_at > now() - interval '1 hour';
 end if;
 return new;
end $$;

drop trigger if exists trg_event_source_marks_projected on public.event_sources;
create trigger trg_event_source_marks_projected after insert on public.event_sources
 for each row execute function public.tg_event_source_marks_projected();

-- Backfill: upcoming, live events whose every source is a projection.
update public.events e set date_status = 'projected'
 where e.date_status = 'confirmed' and e.start_date > now() and e.duplicate_of_id is null
   and exists (select 1 from public.event_sources s where s.event_id = e.id and public.event_source_is_projection(s))
   and not exists (select 1 from public.event_sources s where s.event_id = e.id and not public.event_source_is_projection(s));

-- Two of the review cases carry a second source that is no confirmation either: outxout lists
-- Philadelphia 2027 with no organiser date, and Reykjavik's other sources are 2026 pages. Both
-- organiser pages were checked 2026-12-02 and show 2026 only. Guarded on the stored date.
update public.events set date_status = 'projected'
 where (id = '0ac39392-6749-45a4-923f-8366ad790dd0' and start_date = '2027-06-06T00:00:00+00')
    or (id = '32e964ca-8713-4274-badd-6c04a2ec5a70' and start_date = '2027-08-04T00:00:00+00');

update public.event_quality_issues i
 set status = 'resolved', resolution = 'date_marked_projected', resolved_at = now()
 from public.events e
 where i.event_id = e.id and i.status = 'open' and i.issue_code = 'edition_calendar_source_check'
   and e.date_status = 'projected';

do $verify$
declare v_proj int; v_open int;
begin
 select count(*) into v_proj from public.events where date_status = 'projected';
 if v_proj = 0 then raise exception 'no event was marked projected'; end if;
 select count(*) into v_open from public.event_quality_issues i join public.events e on e.id = i.event_id
  where i.status = 'open' and i.issue_code = 'edition_calendar_source_check' and e.date_status = 'projected';
 if v_open > 0 then raise exception '% calendar findings left open on projected events', v_open; end if;
 if exists (select 1 from public.events e where e.date_status = 'projected'
            and e.id not in ('0ac39392-6749-45a4-923f-8366ad790dd0','32e964ca-8713-4274-badd-6c04a2ec5a70')
            and exists (select 1 from public.event_sources s where s.event_id = e.id
                        and not public.event_source_is_projection(s))) then
  raise exception 'a projected event has a confirming source';
 end if;
end $verify$;
