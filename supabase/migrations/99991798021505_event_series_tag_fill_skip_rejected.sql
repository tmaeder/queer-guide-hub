-- event_series_tag_fill: stop rewriting the same rejected rows every 3 h,
-- then drop the SET prefix.
--
-- The job copies a tagged sibling's tags onto untagged events in the same
-- series. entity_tags_before_write (default-reject vocabulary) strips tags it
-- does not accept, so for 323 events the copy never sticks: tags stay [] and
-- only field_provenance.tags is rewritten, run after run (content_revisions
-- shows the same event rewritten at 21:29, 00:29, 03:29, 06:29, 09:29 on
-- 2026-12-22/23). 165 fills did stick. Each pass spent its 200-row batch on
-- rejects at ~265 ms per events UPDATE: p50 84 s, max 335 s.
--
-- A row whose sibling fill was tried and rejected within 30 days is now
-- skipped; it is retried after that, in case the donor or the vocabulary
-- changed. The cron command becomes the single statement
-- `SELECT public.run_event_series_tag_fill(200);`.
--
-- Patched in place from pg_get_functiondef; the anchor must match once.

do $patch$
declare
  v_src text;
  a1 constant text := E'       and coalesce(cardinality(e.tags), 0) = 0\n       and exists (';
  b1 constant text := E'       and coalesce(cardinality(e.tags), 0) = 0\n'
    || E'       -- tried and rejected by entity_tags_before_write within 30 days\n'
    || E'       and not (coalesce(e.field_provenance->\'tags\'->>\'source\', \'\') = \'derived:series_sibling\'\n'
    || E'                and (e.field_provenance->\'tags\'->>\'at\')::timestamptz > now() - interval \'30 days\')\n'
    || E'       and exists (';
  n int;
begin
  -- functiondef-assert-ok: anchor counts and the patched-marker checks must run on the same raw source that replace() rewrites and executes; stripping comments could make them disagree.
  select pg_get_functiondef('public.run_event_series_tag_fill(integer)'::regprocedure) into v_src;
  if position('tried and rejected by entity_tags_before_write' in v_src) > 0 then
    raise notice 'run_event_series_tag_fill already patched; skipping';
    return;
  end if;
  n := (length(v_src) - length(replace(v_src, a1, ''))) / length(a1);
  if n <> 1 then raise exception 'run_event_series_tag_fill: anchor matched % times', n; end if;
  execute replace(v_src, a1, b1);
end
$patch$;

update public.admin_automations
   set action = jsonb_set(action, '{command}', to_jsonb('SELECT public.run_event_series_tag_fill(200);'::text)),
       updated_at = now()
 where coalesce(action->>'jobname', slug) = 'event_series_tag_fill'
   and action ? 'command'
   and action->>'command' ~* '^\s*set\s+statement_timeout';

do $apply$
declare v_jobid bigint;
begin
  select jobid into v_jobid from cron.job where jobname = 'event_series_tag_fill';
  if v_jobid is not null then
    perform cron.alter_job(v_jobid, command => 'SELECT public.run_event_series_tag_fill(200);');
  end if;
end
$apply$;

do $verify$
begin
  if position('tried and rejected by entity_tags_before_write'
              in (select prosrc from pg_proc where oid = 'public.run_event_series_tag_fill(integer)'::regprocedure)) = 0 then
    raise exception 'run_event_series_tag_fill was not patched';
  end if;
  if exists (select 1 from cron.job where jobname = 'event_series_tag_fill' and command ~* '^\s*set\s') then
    raise exception 'event_series_tag_fill is still SET-prefixed';
  end if;
end
$verify$;
