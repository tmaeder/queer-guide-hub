begin;
do $test$
declare r public.review_queue; changed public.review_queue; report jsonb;
begin
 if has_function_privilege('authenticated','api_private.reconcile_review_evidence()','execute')
 or has_function_privilege('anon','api_private.review_city_target(public.review_queue)','execute') then
  raise exception 'Private rule exposed';
 end if;
 for r in select q.* from public.review_queue q where q.status='pending' and q.review_type='city_link_conflict'
  and q.details->>'linked_region' like 'US-%' and api_private.review_city_target(q) is not null limit 3
 loop
  changed:=r; changed.details:=r.details||'{"restricted":true}'::jsonb;
  if api_private.review_city_target(changed) is not null then raise exception 'Restricted'; end if;
  changed.details:=r.details||'{"manual_hold":true}'::jsonb;
  if api_private.review_city_target(changed) is not null then raise exception 'Hold'; end if;
  changed.details:=r.details||'{"member_ids":[]}'::jsonb;
  if api_private.review_city_target(changed) is not null then raise exception 'Grouped'; end if;
  changed.details:=r.details||'{"evidence":"expired"}'::jsonb;
  if api_private.review_city_target(changed) is not null then raise exception 'Stale'; end if;
  changed:=r; changed.status:='rejected';
  if api_private.review_city_target(changed) is not null then raise exception 'Already decided'; end if;
 end loop;
 report:=api_private.reconcile_review_evidence();
 if report ? 'busy' or (report->>'relinked')::int<>(select count(*) from public.review_queue
  where review_type='city_link_corrected' and details->>'rule'='city_region_receipt_v2' and resolved_at=now()) then
  raise exception 'Audit mismatch';
 end if;
 if (api_private.reconcile_review_evidence()->>'relinked')::int<>0 then raise exception 'Not idempotent'; end if;
end
$test$;
rollback;
