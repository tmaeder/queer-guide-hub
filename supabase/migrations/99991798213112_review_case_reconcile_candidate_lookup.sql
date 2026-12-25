-- review_case_reconcile: look up only the candidate ids in each source view.
--
-- review_case_reconcile auto-paused on 2026-12-22 21:01 UTC after three
-- statement timeouts (45 s), and it had paused the same way on 2026-12-16.
-- Its run time crept through the day before each pause (22 s at 12:00, 44 s at
-- 20:01), and every timeout sat in the "withdrawn" query of
-- api_private.reconcile_completed_record_cases.
--
-- That query anti-joins the active cases of one queue to the queue's source
-- view: left join <view> on id = case ... end where id is null. The planner
-- misestimates both sides (1 case row, 20 view rows) and runs a nested loop
-- with the id equality as a JOIN FILTER, so the whole view is rescanned for
-- every case. Measured on prod (staging queue, 2026-12-25): 64 cases x 490 live
-- staging rows = 31,269 rows removed by the join filter. The cost is cases x
-- live rows, so it grows with both backlogs, which is the creep before each
-- pause.
--
-- Now each source first materializes its candidate cases, reads the view only
-- for those ids (v.id = any(array(...)), an index condition on the view's id),
-- and anti-joins against that small set. Same rows on all 10 sources that held
-- active cases (compared on prod, limit 2000), 2-7x faster at today's backlog,
-- and linear in the candidate count instead of the product.
--
-- The function is patched from its live definition with exactly-once anchors,
-- not restated. A re-run finds the new text and does nothing.
do $patch$
declare
  v_src text := pg_get_functiondef('api_private.reconcile_completed_record_cases(integer,boolean)'::regprocedure);
  v_old_head text := E'   select c.* from public.admin_review_cases c\n   left join public.%I current_item on current_item.id=case when pg_input_is_valid(c.item->>''id'',''uuid'') then (c.item->>''id'')::uuid end\n   where c.active';
  v_new_head text := E'   with cand as materialized (\n    select c.id, (c.item->>''id'')::uuid item_id from public.admin_review_cases c\n   where c.active';
  v_old_tail text := E' and pg_input_is_valid(c.item->>''id'',''uuid'') and current_item.id is null\n   order by c.id limit $2 for update of c skip locked';
  v_new_tail text := E' and pg_input_is_valid(c.item->>''id'',''uuid'')),\n   live as materialized (select v.id from public.%I v where v.id = any(array(select item_id from cand)))\n   select c.* from public.admin_review_cases c join cand on cand.id=c.id\n   where not exists (select 1 from live where live.id=cand.item_id)\n   order by c.id limit $2 for update of c skip locked';
begin
  if position('with cand as materialized' in v_src) > 0 then
    raise notice 'reconcile_completed_record_cases already patched';
    return;
  end if;
  if (length(v_src) - length(replace(v_src, v_old_head, ''))) / length(v_old_head) <> 1
     or (length(v_src) - length(replace(v_src, v_old_tail, ''))) / length(v_old_tail) <> 1 then
    raise exception 'reconcile_completed_record_cases: selector anchors not found exactly once';
  end if;
  execute replace(replace(v_src, v_old_head, v_new_head), v_old_tail, v_new_tail);
end $patch$;

do $verify$
declare v_src text := pg_get_functiondef('api_private.reconcile_completed_record_cases(integer,boolean)'::regprocedure);
begin
  if position('current_item' in v_src) > 0 then
    raise exception 'reconcile_completed_record_cases still anti-joins the whole source view';
  end if;
  if position('v.id = any(array(select item_id from cand))' in v_src) = 0
     or position('for update of c skip locked' in v_src) = 0
     or position('review_case_reconcile'' and not enabled' in v_src) = 0 then
    raise exception 'reconcile_completed_record_cases lost its candidate lookup, row lock or pause check';
  end if;
end $verify$;
