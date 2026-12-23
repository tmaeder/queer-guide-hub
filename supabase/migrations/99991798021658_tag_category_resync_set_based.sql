-- tag_category_resync: one set-based query instead of ~10.8k function calls,
-- then drop the SET prefix.
--
-- The daily job's text-mirror step called public.tag_category_mirror_want(u.id)
-- for every unified_tags row. That is a SQL wrapper (SET search_path, so never
-- inlined) around api_private.tag_category_mirror_want (also SET search_path),
-- so each of ~10.8k calls planned its own query: the step alone exceeded 55 s
-- standalone; the job ran p50 225 s, max 300 s.
--
-- The same choice (primary first, then the most specific level, then the
-- oldest assignment, then category_id) is now one DISTINCT ON over
-- tag_category_assignments joined to unified_tags: 1.7 s, same rows (0 on
-- 2026-12-23). tag_category_mirror_want itself is unchanged and still serves
-- its other callers; the ORDER BY here must stay in step with it.
--
-- The cron command becomes the single statement
-- `select public.run_tag_category_resync(2000);`.

do $patch$
declare
  v_src text;
  a1 constant text := E'      cross join lateral (select public.tag_category_mirror_want(u.id) as want) w\n';
  b1 constant text := E'      join (select distinct on (a.tag_id) a.tag_id, tc.name as want\n'
    || E'              from public.tag_category_assignments a\n'
    || E'              join public.tag_categories tc on tc.id = a.category_id\n'
    || E'             -- same order as api_private.tag_category_mirror_want\n'
    || E'             order by a.tag_id, a.is_primary desc nulls last, tc.level desc,\n'
    || E'                      a.created_at asc, a.category_id) w on w.tag_id = u.id\n';
  n int;
begin
  -- functiondef-assert-ok: anchor counts and the patched-marker checks must run on the same raw source that replace() rewrites and executes; stripping comments could make them disagree.
  select pg_get_functiondef('public.run_tag_category_resync(integer)'::regprocedure) into v_src;
  if position('same order as api_private.tag_category_mirror_want' in v_src) > 0 then
    raise notice 'run_tag_category_resync already patched; skipping';
    return;
  end if;
  n := (length(v_src) - length(replace(v_src, a1, ''))) / length(a1);
  if n <> 1 then raise exception 'run_tag_category_resync: anchor matched % times', n; end if;
  execute replace(v_src, a1, b1);
end
$patch$;

update public.admin_automations
   set action = jsonb_set(action, '{command}', to_jsonb('select public.run_tag_category_resync(2000);'::text)),
       updated_at = now()
 where coalesce(action->>'jobname', slug) = 'tag_category_resync'
   and action ? 'command'
   and action->>'command' ~* '^\s*set\s+statement_timeout';

do $apply$
declare v_jobid bigint;
begin
  select jobid into v_jobid from cron.job where jobname = 'tag_category_resync';
  if v_jobid is not null then
    perform cron.alter_job(v_jobid, command => 'select public.run_tag_category_resync(2000);');
  end if;
end
$apply$;

do $verify$
begin
  if position('same order as api_private.tag_category_mirror_want'
              in (select prosrc from pg_proc where oid = 'public.run_tag_category_resync(integer)'::regprocedure)) = 0 then
    raise exception 'run_tag_category_resync was not patched';
  end if;
  if exists (select 1 from cron.job where jobname = 'tag_category_resync' and command ~* '^\s*set\s') then
    raise exception 'tag_category_resync is still SET-prefixed';
  end if;
end
$verify$;
