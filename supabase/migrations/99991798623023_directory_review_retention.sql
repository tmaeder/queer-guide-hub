-- Retain closure decisions throughout the existing 90-day suppression window.
-- Monitoring needs the opted-in row, including the reviewed identity and sources.
do $migration$
declare previous text:=pg_get_functiondef('public.run_review_queue_retention(integer)'::regprocedure);
 updated text;
begin
 updated:=replace(previous,$old$WHERE CASE$old$,
 $new$WHERE CASE
        WHEN r2.review_type='directory_closure_check' THEN
          r2.status <> 'pending' and coalesce(r2.resolved_at,r2.created_at)<now()-interval '90 days'
          and (r2.details->>'monitor_reopening') is distinct from 'true'$new$);
 if position('monitor_reopening' in updated)=0 then raise exception 'Unexpected retention function';end if;
 execute updated;
end $migration$;
