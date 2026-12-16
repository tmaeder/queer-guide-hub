-- A due retry must not wait behind every new proposal in its source.
-- Keep source interleaving, backoff, shared leases and batch limits intact.
set local lock_timeout='5s';
do $ordering$
declare definition text;
 within_source text:='order by j.attempts, j.next_attempt_at, c.created_at, c.id';
 across_sources text:='order by e.rank, e.attempts, e.next_attempt_at, j.case_id';
begin
 definition:=regexp_replace(pg_get_functiondef('public.claim_jev_review_jobs(integer)'::regprocedure),'/\*[\s\S]*?\*/','','g');
 definition:=regexp_replace(definition,'--[^'||chr(10)||']*','','g');
 if (length(definition)-length(replace(definition,within_source,'')))/length(within_source)<>1
  or (length(definition)-length(replace(definition,across_sources,'')))/length(across_sources)<>1
 then raise exception 'Jev claim ordering changed; retry fairness was not applied';end if;
 definition:=replace(definition,within_source,'order by j.next_attempt_at, j.attempts, c.created_at, c.id');
 execute replace(definition,across_sources,'order by e.rank, e.next_attempt_at, e.attempts, j.case_id');
end $ordering$;
