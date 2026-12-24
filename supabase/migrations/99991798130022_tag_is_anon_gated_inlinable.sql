-- tag_is_anon_gated must stay INLINABLE: it is the anon RLS predicate on
-- unified_tags (policy unified_tags_public_gated_read), evaluated per row.
--
-- 20260915210013_harden_public_api_phase1 stamped `SET search_path` on every
-- public function that lacked one, this one included. A SQL function with a
-- SET clause is never inlined, so every row paid a function call plus a GUC
-- swap. Measured on prod 2026-12-24 as anon, 7,527 active tags:
--   with SET: 1.8-2.4 s    inlined predicate: 0.16-0.40 s   (3 runs each)
-- Offset pages re-evaluate the predicate for every skipped row, so the
-- glossary's concurrent page reads (useCentralizedTags) hit the 3 s anon
-- statement_timeout and /tags?q=… never loaded.
--
-- The body references no schema-qualified or unqualified object (only
-- coalesce and literals), so search_path cannot change its meaning: dropping
-- the SET has no security effect. Do NOT re-add one.

alter function public.tag_is_anon_gated(boolean, text) reset search_path;

do $verify$
begin
  if exists (
    select 1 from pg_proc
    where oid = 'public.tag_is_anon_gated(boolean,text)'::regprocedure
      and proconfig is not null
  ) then
    raise exception 'tag_is_anon_gated still carries a SET clause; it will not inline';
  end if;
end
$verify$;
