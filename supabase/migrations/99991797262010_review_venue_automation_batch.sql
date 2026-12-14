-- Leave runtime for sibling recovery rules in the shared recurring worker.
set local lock_timeout='5s';
do $patch$
declare d text; a text:='api_private.reconcile_outxout_event_venues(v_limit,p_dry_run)';
begin
 d:=pg_get_functiondef('api_private.run_review_automatic_resolution(integer,boolean)'::regprocedure);
 if (length(d)-length(replace(d,a,'')))/length(a)<>1 then raise exception 'Publisher recovery hook changed';end if;
 execute replace(d,a,'api_private.reconcile_outxout_event_venues(least(v_limit,10),p_dry_run)');
end $patch$;
