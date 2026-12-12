-- Prune event_gap_queue rows the candidate scan can never pick.
--
-- After 99991797076854 the remaining cost of claim_event_gaps() is the
-- candidate scan: every claim joins all due queue rows of the lane to events,
-- re-checks eligibility and sorts them, to return 4-8. Measured on prod
-- 2026-12-12, most due rows can never pass that check:
--
--   lane     due now   eligible   ineligible
--   image      9,326      3,088        6,238  (67%)
--   content   20,747      9,895       10,852  (52%)
--
-- (mostly events that finished, were merged away, or for the image lane already
-- have images and no open image issue). Nothing ever removes them, so they are
-- re-evaluated on every claim, forever.
--
-- The throttled enrollment branch (once per 30 minutes per lane) now first
-- deletes up to 2,000 of the lane's unleased queue rows whose event fails the
-- candidate scan's own eligibility predicate, and this migration clears the
-- existing backlog once (in a dry run the first claim that pruned ~6,100 image
-- rows itself took 39 s, too close to the claim's 45 s limit, and the content
-- lane holds ~10,800). Deleting, not parking, is deliberate:
-- enrollment only re-enrolls an event that has no queue row or whose input
-- hash changed, so a parked row for an event that later gets an open image
-- issue (which does not change the hash) would never come back, while a
-- deleted one is re-enrolled on the next enrollment pass. Rows for explicit
-- p_event_ids calls are never pruned. The lost per-row history (attempts,
-- last outcome) belongs to events that are not eligible anyway.
--
-- The pruning predicate is not retyped: it is extracted from the live
-- candidate CTE (with its next_attempt_at / lease filter removed), so it is
-- exactly the predicate the scan applies and cannot drift from it in this
-- file. The body is patched from pg_get_functiondef and keeps its SET clauses.
--
-- functiondef-assert-ok: the patch block reads the LIVE body and re-executes
-- it, so its comments must survive; stripping them would drop them from the
-- new definition. The 'already prunes' test looks for
-- 'delete from public.event_gap_queue dq', which no comment in
-- claim_event_gaps contains, and the extracted candidate predicate spans a
-- region with no comments (checked against the live definition, 2026-12-12).
--
-- Undo: restore the function body from 99991797076854.

do $patch$
declare
  v_def    text;
  v_pred   text;
  v_anchor text;
  v_prune  text;
  v_lane   text;
  v_deleted bigint;
begin
  select pg_get_functiondef('public.claim_event_gaps(text,uuid,integer,uuid[],boolean)'::regprocedure)
    into v_def;

  if position('delete from public.event_gap_queue dq' in v_def) > 0 then
    raise notice 'claim_event_gaps already prunes; left alone';
    return;
  end if;

  -- The candidate CTE's eligibility predicate, as the scan applies it.
  v_pred := substring(v_def from
    'where q\.lane=p_lane and (.*?)\n     and \(p_event_ids is null or e\.id=any\(p_event_ids\)\)\n   order by');
  if v_pred is null then
    raise exception 'claim_event_gaps: candidate predicate not found';
  end if;
  if (length(v_pred) - length(replace(v_pred,
        E'\n     and q.next_attempt_at<=now() and coalesce(q.lease_until,''-infinity'')<now()', '')))
     = 0 then
    raise exception 'claim_event_gaps: candidate timing filter not found';
  end if;
  v_pred := replace(v_pred,
    E'\n     and q.next_attempt_at<=now() and coalesce(q.lease_until,''-infinity'')<now()', '');
  if v_pred ~ '\mq\.' then
    raise exception 'claim_event_gaps: candidate predicate still references the queue alias: %', v_pred;
  end if;

  -- Bounded to 2,000 rows per pass, so a lane that accumulates a large
  -- backlog of dead rows can never push a claim past its timeout.
  v_prune :=
       E'   -- Prune (99991797076856): drop unleased rows the candidate scan can never\n'
    || E'   -- pick; enrollment re-adds them if the event becomes eligible again.\n'
    || E'   delete from public.event_gap_queue dq\n'
    || E'    where dq.lane=p_lane and p_event_ids is null\n'
    || E'      and dq.event_id in (\n'
    || E'        select x.event_id from public.event_gap_queue x\n'
    || E'         where x.lane=p_lane and coalesce(x.lease_until,''-infinity'')<now()\n'
    || E'           and not exists(select 1 from public.events e where e.id=x.event_id and '
    || v_pred || E')\n'
    || E'         limit 2000);\n';

  v_anchor := E' if not p_dry_run and v_enroll then\n   insert into public.event_gap_queue as q(event_id,lane,input_hash)';
  if (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 then
    raise exception 'claim_event_gaps: enrollment anchor does not occur exactly once (is 99991797076854 applied?)';
  end if;
  v_def := replace(v_def, v_anchor,
    E' if not p_dry_run and v_enroll then\n' || v_prune
    || E'   insert into public.event_gap_queue as q(event_id,lane,input_hash)');

  execute v_def;

  -- One-time cleanup of the existing backlog, here rather than inside the
  -- first claims, so no claim has to delete thousands of rows under its
  -- statement timeout. Same predicate, lane substituted.
  for v_lane in select unnest(array['image', 'content']) loop
    execute format(
      'delete from public.event_gap_queue dq where dq.lane = %L'
      || ' and coalesce(dq.lease_until, ''-infinity'') < now()'
      || ' and not exists(select 1 from public.events e where e.id = dq.event_id and %s)',
      v_lane, replace(v_pred, 'p_lane', quote_literal(v_lane)));
    get diagnostics v_deleted = row_count;
    raise notice 'event_gap_queue: pruned % ineligible % rows', v_deleted, v_lane;
  end loop;
end
$patch$;

notify pgrst, 'reload schema';

do $verify$
declare
  v_src text;
  v_cfg text[];
begin
  select p.prosrc, p.proconfig into v_src, v_cfg
    from pg_proc p
   where p.oid = 'public.claim_event_gaps(text,uuid,integer,uuid[],boolean)'::regprocedure;

  if position('delete from public.event_gap_queue dq' in v_src) = 0
     or position('where dq.lane=p_lane and p_event_ids is null' in v_src) = 0
     or position('not exists(select 1 from public.events e where e.id=x.event_id and ' in v_src) = 0
     or position('limit 2000);' in v_src) = 0 then
    raise exception 'claim_event_gaps does not prune ineligible queue rows';
  end if;

  -- The prune must sit inside the throttled enrollment branch, not run on
  -- every claim.
  if position('delete from public.event_gap_queue dq' in v_src)
     < position('if not p_dry_run and v_enroll then' in v_src) then
    raise exception 'claim_event_gaps prune is outside the throttled branch';
  end if;

  if not ('plan_cache_mode=force_custom_plan' = any(v_cfg)) then
    raise exception 'claim_event_gaps lost force_custom_plan';
  end if;
end
$verify$;
