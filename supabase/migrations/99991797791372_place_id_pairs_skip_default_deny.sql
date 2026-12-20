-- Venue duplicate pairs found by a shared Google place id wait for a person.
--
-- 99991797665182 queues a pair when two venues share a place id but the names
-- or house numbers do not corroborate an automatic merge. Every one of the 11
-- pairs it queued on 2026-12-19 was closed within minutes by
-- run_review_default_deny ("automated research could not verify"), and a
-- rejected pair is never suggested again. Read by hand on 2026-12-20, 8 of the
-- 11 were real duplicates (same phone, same listing) and were merged, so the
-- automatic rejection was discarding correct work. Owner decision 2026-12-20:
-- these pairs skip the default deny and stay open for a person.
--
-- Patched from the live definition with an exactly-once anchor rather than
-- restated, so the rest of the function is untouched.
set lock_timeout = '5s';

do $patch$
declare
  v_src text := pg_get_functiondef('api_private.run_review_default_deny(integer,boolean)'::regprocedure);
  v_anchor text := $a$and coalesce(wl.outcome->>'reason','') <> all(keep_reasons)$a$;
  v_skip text := $a$
   and not (wl.item->>'queue_type' = 'dedup-review' and wl.item#>>'{meta,reason}' = 'google_place_id')$a$;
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
  if position($a$wl.item#>>'{meta,reason}' = 'google_place_id'$a$ in v_src) = 0 then
    raise exception 'P1 failed: place-id dedup pairs are not excluded from the default deny';
  end if;
  if position('human_only' in v_src) = 0 then
    raise exception 'P2 failed: human-only exclusion missing';
  end if;
end
$verify$;

reset lock_timeout;
