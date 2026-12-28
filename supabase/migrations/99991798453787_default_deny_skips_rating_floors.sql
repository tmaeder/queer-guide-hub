-- Marketplace rating-floor reviews wait for a person.
--
-- 99991798450242 queued 117 content_rating_floor reviews (a product raised to
-- adult in a department that does not support it). Between 10:15 and 10:25 UTC
-- on 2026-12-28, run_review_default_deny closed 57 of them as "automated
-- research could not verify (missing_source)". There is no external source for
-- a rating decision: the evidence is the product itself, so the default deny
-- can only ever reject them. Owner decision 2026-12-28: these rows skip the
-- default deny and stay open for a person.
--
-- Patched from the live definition with an exactly-once anchor (the
-- 99991797791372 pattern), so the rest of the function is untouched.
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

do $verify$
declare v_src text := regexp_replace(pg_get_functiondef('api_private.run_review_default_deny(integer,boolean)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
begin
  if position($a$wl.item#>>'{meta,field}' = 'content_rating_floor'$a$ in v_src) = 0 then
    raise exception 'P1 failed: rating-floor reviews are not excluded from the default deny';
  end if;
  if position($a$wl.item#>>'{meta,reason}' = 'google_place_id'$a$ in v_src) = 0 then
    raise exception 'P2 failed: place-id dedup exclusion lost';
  end if;
end
$verify$;

reset lock_timeout;
