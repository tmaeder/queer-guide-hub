-- LIVENESS_STALE ("nobody has confirmed this event") was raised for every upcoming event not verified in the
-- last 7 days, however far away and however recently its source had listed that date. All 1,617 open findings
-- on 2026-12-26 were such events; 1,507 of them start more than two weeks out.
--
-- A person is asked only when the event starts within 7 days, no source has listed it for 14 days, nobody
-- has verified it, and the machine check has not come round for a week. The machine check
-- (event-liveness-checker) covers the next 14 days (2,647 events, about 600 a day, longest unchecked first).
-- It no longer counts a reachable page as proof: an event it could not find on its page is stored as
-- unknown, not as verified. So this finding opens rarely by design; 675 near events never checked so far
-- wait for the machine, not for a person.
do $patch$
declare v_fn constant regprocedure:='public.event_quality_findings(uuid)'::regprocedure; v_def text:=pg_get_functiondef('public.event_quality_findings(uuid)'::regprocedure);
 v_from constant text:=$a$and (last_verified_at is null or last_verified_at<now()-interval '7 days') and not api_private.event_date_reviewed_unconfirmed($a$;
 v_to constant text:=$b$and (last_verified_at is null or last_verified_at<now()-interval '7 days')
        and (start_date is null or start_date<now()+interval '7 days')
        and liveness_checked_at<now()-interval '7 days'
        and not exists(select 1 from public.event_sources seen where seen.event_id=e.id and seen.last_seen_at>now()-interval '14 days')
        and not api_private.event_date_reviewed_unconfirmed($b$;
begin
 if position('seen.last_seen_at' in v_def)>0 then return;end if; -- functiondef-assert-ok: idempotence test on code no comment contains
 if (length(v_def)-length(replace(v_def,v_from,'')))/length(v_from)<>1 then raise exception 'LIVENESS_STALE anchor not found exactly once';end if;
 execute replace(v_def,v_from,v_to);
end $patch$;

with done as (
 update public.event_quality_issues i set status='resolved',resolution='liveness_check_not_due',resolved_at=now()
 from public.events e where e.id=i.event_id and i.issue_code='LIVENESS_STALE' and i.status='open'
  and (e.start_date>=now()+interval '7 days' or e.liveness_checked_at is null or e.liveness_checked_at>=now()-interval '7 days'
   or exists(select 1 from public.event_sources s where s.event_id=e.id and s.last_seen_at>now()-interval '14 days'))
 returning i.event_id)
update public.event_quality_current q set open_issue_codes=array_remove(q.open_issue_codes,'LIVENESS_STALE'),
 issue_codes=array_remove(q.issue_codes,'LIVENESS_STALE') from done where q.event_id=done.event_id;
