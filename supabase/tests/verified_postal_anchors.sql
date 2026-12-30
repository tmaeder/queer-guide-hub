begin;
do $test$
declare held uuid; stale uuid; n integer;
begin
 perform pg_advisory_xact_lock(hashtext('reconcile_city_links'));
 if has_function_privilege('anon','api_private.reconcile_postal_anchors()','EXECUTE')
  or has_function_privilege('authenticated','api_private.reconcile_postal_anchors()','EXECUTE')
  or position('api_private.reconcile_postal_anchors()' in pg_get_functiondef('api_private.reconcile_review_evidence()'::regprocedure))=0
 then raise exception 'Bad permissions or missing integration'; end if;
 select id into held from public.review_queue where status='pending' and review_type='city_link_conflict'
  and entity_type='venue' and details->>'linked_city'='Fukuoka' and details->>'restricted'='false' and details->>'reason'='distant city' limit 1;
 select id into stale from public.review_queue where status='pending' and review_type='city_link_conflict'
  and entity_type='venue' and details->>'linked_city'='Milan' and entity_id in (select id from public.venues where postal_code in ('21100','28100')) and details->>'restricted'='false' and details->>'reason'='distant city' limit 1;
 update public.review_queue set details=details||'{"manual_hold":true}'::jsonb where id=held;
 update public.review_queue set details=details||'{"evidence":"stale"}'::jsonb where id=stale;
 n:=api_private.reconcile_postal_anchors();
 if exists(select from public.review_queue where id in (held,stale) and status<>'pending')
  or api_private.reconcile_postal_anchors()<>0 then raise exception 'Hold, stale guard or idempotency failed';end if;
 if n<>(select count(*) from public.review_queue a join public.review_queue q on q.id=(a.details->>'review_id')::uuid
    join public.venues v on v.id=q.entity_id and a.entity_id=v.id
    where a.details->>'rule'='postal_anchor_v1' and a.resolved_at=now() and q.status='resolved'
    and q.details->>'restricted'='false' and v.latitude is not null and v.longitude is not null
    and not v.safety_gated and not v.gated_location_private and v.city_id::text=a.details->>'city_id' and v.city_id::text<>q.details->>'city_id')
 then raise exception 'Inconsistent audit';end if;
end $test$;
rollback;
