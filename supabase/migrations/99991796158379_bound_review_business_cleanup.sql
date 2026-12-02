-- 99991796158379_bound_review_business_cleanup
--
-- TODO: why this migration exists.

-- The first scheduled drain timed out at 90 seconds while auditing 200 merged
-- organizations, rolling back unrelated publisher repairs in the same run.
-- Five organizations completed in under a second in production; drain ten per
-- cycle and retain the existing reconciliation rules and audit trail.
set local lock_timeout='5s';
do $patch$
declare definition text;
 anchor text:='public.reconcile_superseded_business_findings(v_limit,v_dry)';
begin
 definition:=pg_get_functiondef('api_private.reconcile_dead_review_groups(integer,boolean)'::regprocedure);
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1
 then raise exception 'Dead review business drain contract changed';end if;
 execute replace(definition,anchor,
  'public.reconcile_superseded_business_findings(least(v_limit,10),v_dry)');
end $patch$;
