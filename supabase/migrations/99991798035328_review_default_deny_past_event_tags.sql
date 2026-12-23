-- Review default-deny: also close tag proposals on events that are over or
-- merged away.
--
-- tag_review_automation_context() returns blocker 'protected_review' when the
-- target record is not publicly visible, and those cases are escalated to a
-- person. Measured 2026-12-23: all 298 open entity-tag-rules-v1 cases were
-- this shape, 177 of them on events with status 'completed'. A tag on an event
-- that has ended changes nothing a reader sees and no one can verify it any
-- more, so the case is a decision without consequence.
--
-- Rejecting keeps the event's tags as they are. Proposals on draft
-- organizations and on venues outside tag visibility stay with a person: those
-- records can become public again, and a rejection would block the tag for good.
set lock_timeout = '5s';
do $patch$
declare
  d text;
  anchor text := $a$  from d where rc.active and rc.item->>'queue_type'='tags' and (rc.item->>'id')::uuid=d.id;
 end if;$a$;
  addition text := $b$  from d where rc.active and rc.item->>'queue_type'='tags' and (rc.item->>'id')::uuid=d.id;
 end if;

 -- Tag proposals on events that are over or merged away: nothing to decide.
 if not p_dry_run then
  with d as (
   update public.tag_suggestions t set status='rejected', reviewed_by=null, reviewed_at=now()
   from public.events e
   where t.status='pending' and t.source='entity-tag-rules-v1' and t.entity_type='event'
     and t.reviewed_by is null and t.reviewed_at is null
     and e.id=t.entity_id and (e.status='completed' or e.duplicate_of_id is not null)
   returning t.id)
  update public.admin_review_cases rc set active=false, updated_at=now()
  from d where rc.active and rc.item->>'queue_type'='tags' and (rc.item->>'id')::uuid=d.id;
 end if;$b$;
begin
  d := pg_get_functiondef('api_private.run_review_default_deny(integer,boolean)'::regprocedure);
  if (length(d) - length(replace(d, anchor, ''))) / length(anchor) <> 1 then
    raise exception 'run_review_default_deny: tag-warning block not found exactly once';
  end if;
  execute replace(d, anchor, addition);
end $patch$;
reset lock_timeout;

do $verify$
begin
  -- Check a code token, not the comment above the block (a comment-only match proves nothing).
  if position('e.status=''completed'' or e.duplicate_of_id is not null' in
       regexp_replace(pg_get_functiondef('api_private.run_review_default_deny(integer,boolean)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'run_review_default_deny: past-event tag block missing';
  end if;
end $verify$;
