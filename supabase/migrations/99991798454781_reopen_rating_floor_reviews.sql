-- Reopen the rating-floor reviews the default deny closed.
--
-- 99991798453787 (#7362) keeps content_rating_floor reviews out of
-- run_review_default_deny. Before it landed, the default deny had already
-- closed 116 of them as "automated research could not verify": every one with
-- reviewer_id NULL, every listing still active, and the protective floor still
-- in place. A rating decision has no external source, so that rejection is
-- not a decision about the product. These rows go back to `open` for a person.
-- Nothing is approved here.
--
-- The patch block is a copy of #7362's (same anchor, same skip text, returns
-- early when present), so this file is correct whichever of the two applies
-- first. Without it, reopened rows would be default-denied again within
-- minutes.
--
-- The previous machine note is kept inside the new reviewer_note.
set lock_timeout = '5s';

do $patch$
declare
  v_src text := pg_get_functiondef('api_private.run_review_default_deny(integer,boolean)'::regprocedure);
  v_anchor text := $a$and coalesce(wl.outcome->>'reason','') <> all(keep_reasons)$a$;
  v_skip text := $a$
   and not (wl.item->>'queue_type' = 'quality-marketplace' and wl.item#>>'{meta,field}' = 'content_rating_floor')$a$;
  v_n int;
begin
  if position(v_skip in v_src) > 0 then return; end if;
  v_n := (length(v_src) - length(replace(v_src, v_anchor, ''))) / length(v_anchor);
  if v_n <> 1 then
    raise exception 'run_review_default_deny: expected the keep_reasons filter exactly once, found %', v_n;
  end if;
  execute replace(v_src, v_anchor, v_anchor || v_skip);
end
$patch$;

revoke all on function api_private.run_review_default_deny(integer,boolean) from public, anon, authenticated, service_role;

update public.entity_review_queue q
   set status = 'open',
       reviewed_at = null,
       reviewer_note = 'Reopened 2026-12-28 by migration 99991798454781: the default deny cannot decide a rating floor. Earlier machine note: ' || coalesce(q.reviewer_note, '')
 where q.field = 'content_rating_floor'
   and q.status = 'rejected'
   and q.reviewer_id is null
   and q.reviewer_note like 'Default deny:%'
   and exists (select 1 from public.marketplace_listings m where m.id = q.entity_id and m.status = 'active')
   and not exists (
     select 1 from public.entity_review_queue o
      where o.entity_type = q.entity_type and o.entity_id = q.entity_id
        and o.field = q.field and o.status = 'open');

do $verify$
declare
  v_src text := regexp_replace(pg_get_functiondef('api_private.run_review_default_deny(integer,boolean)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
  v_left int;
begin
  if position($a$wl.item#>>'{meta,field}' = 'content_rating_floor'$a$ in v_src) = 0 then
    raise exception 'P1 failed: rating-floor reviews are not excluded from the default deny';
  end if;
  select count(*) into v_left
    from public.entity_review_queue q
    join public.marketplace_listings m on m.id = q.entity_id and m.status = 'active'
   where q.field = 'content_rating_floor' and q.status = 'rejected'
     and q.reviewer_id is null and q.reviewer_note like 'Default deny:%'
     and not exists (
       select 1 from public.entity_review_queue o
        where o.entity_type = q.entity_type and o.entity_id = q.entity_id
          and o.field = q.field and o.status = 'open');
  if v_left <> 0 then
    raise exception 'P2 failed: % rating-floor reviews on active listings are still closed by the default deny', v_left;
  end if;
end
$verify$;

reset lock_timeout;
