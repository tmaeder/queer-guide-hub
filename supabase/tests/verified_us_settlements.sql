begin;
do $test$
declare held uuid; stale uuid; n integer;
begin
 perform pg_advisory_xact_lock(hashtext('reconcile_city_links'));
 if has_function_privilege('anon','api_private.reconcile_foreign_centres()','EXECUTE')
  or has_function_privilege('authenticated','api_private.reconcile_foreign_centres()','EXECUTE')
  or has_function_privilege('anon','api_private.reconcile_us_place_points()','EXECUTE')
  or has_function_privilege('authenticated','api_private.reconcile_us_place_points()','EXECUTE')
  or position('api_private.reconcile_us_place_points()' in pg_get_functiondef('api_private.reconcile_review_evidence()'::regprocedure))=0
 then raise exception 'Bad permissions or missing integration'; end if;
 select id into held from public.review_queue where status='pending' and review_type='city_link_conflict'
  and entity_type='venue' and details->>'linked_city'='Southfield' and details->>'restricted'='false' and details->>'reason'='distant city' limit 1;
 select id into stale from public.review_queue where status='pending' and review_type='city_link_conflict'
  and entity_type='venue' and details->>'linked_city'='Laval' and details->>'restricted'='false' and details->>'reason'='distant city' limit 1;
 update public.review_queue set details=details||'{"manual_hold":true}'::jsonb where id=held;
 update public.review_queue set details=details||'{"evidence":"stale"}'::jsonb where id=stale;
 n:=api_private.reconcile_us_place_points()+api_private.reconcile_foreign_centres();
 if exists(select from public.review_queue where id in (held,stale) and status<>'pending')
  or api_private.reconcile_us_place_points()<>0 or api_private.reconcile_foreign_centres()<>0 then raise exception 'Hold, stale guard or idempotency failed';end if;
 if n<>(select count(*) from public.review_queue a join public.review_queue q on q.id=(a.details->>'review_id')::uuid
    join public.venues v on v.id=q.entity_id and a.entity_id=v.id
    where a.details->>'rule'in ('us_place_point_v1','foreign_centre_v1') and a.resolved_at=now() and q.status='resolved'
    and q.details->>'restricted'='false'
    and not v.safety_gated and not v.gated_location_private and v.city_id::text=a.details->>'city_id' and case a.details->>'rule'
     when 'us_place_point_v1' then v.city_id::text<>q.details->>'city_id' and v.latitude is not null and v.longitude is not null
     else v.city_id::text=q.details->>'city_id' and v.latitude is null and v.longitude is null end)
 then raise exception 'Inconsistent audit';end if;
end $test$;
rollback;
