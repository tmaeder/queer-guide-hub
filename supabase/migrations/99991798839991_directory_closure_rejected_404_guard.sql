-- A newer access restriction is inconclusive, not closure evidence.
-- Preserve an explicit same-URL human rejection of an older social 404,
-- even after the pending row has been closed. A genuinely newer 404,
-- independent closure evidence or an expired decision still enters review.
-- This migration replaces only the existing routine; it runs no jobs and
-- changes no existing review or listing rows.
do $patch$
declare
 src text := pg_get_functiondef('api_private.directory_closure_watch()'::regprocedure);
 anchor text := $old$and r.status='pending' and r.review_type='directory_closure_check'$old$;
 replacement text := $new$and r.review_type='directory_closure_check'
       and (r.status='pending' or (
         r.status='rejected' and r.resolved_by is not null
         and s.evidence->>'website'='Publisher HTTP 404'
         and r.resolved_at>=s.checked_at
         and r.resolved_at>now()-interval '90 days'
         and r.resolved_at<=now()
       ))$new$;
begin
 if position(replacement in src)>0 then
   if position(anchor in src)>0 then raise exception 'Unexpected duplicate old closure-watch predicate'; end if;
   return;
 end if;
 if length(src)-length(replace(src,anchor,''))<>length(anchor) then
   raise exception 'Unexpected directory_closure_watch predicate; refusing to patch';
 end if;
 execute replace(src,anchor,replacement);
end
$patch$;
