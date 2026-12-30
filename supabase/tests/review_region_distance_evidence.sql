begin;
do $test$
begin
 if has_function_privilege('anon','api_private.reconcile_caba_streets()','EXECUTE')
  or has_function_privilege('authenticated','api_private.reconcile_caba_streets()','EXECUTE')
  or position('api_private.reconcile_caba_streets()' in pg_get_functiondef('api_private.reconcile_review_evidence()'::regprocedure))=0
 then raise exception 'Unexpected permissions or missing workflow';end if;
 perform pg_advisory_xact_lock(hashtext('reconcile_city_links'));
 perform api_private.reconcile_caba_streets();
 if api_private.reconcile_caba_streets()<>0 then raise exception 'Repeat changed rows';end if;
 if exists(select from public.review_queue a
  left join public.review_queue q on q.id=(a.details->>'review_id')::uuid
  where a.details->>'rule'='caba_street_v1' and a.resolved_at=now() and
   (q.status is distinct from 'resolved' or q.details->>'restricted' is distinct from 'false'
    or q.details->>'segment' is distinct from a.details->>'segment'
    or a.details->>'state' is distinct from 'Autonomous City of Buenos Aires'
    or a.details->>'previous_city_id' is distinct from a.details->>'city_id'))
 then raise exception 'Inconsistent correction';end if;
end $test$;
rollback;
