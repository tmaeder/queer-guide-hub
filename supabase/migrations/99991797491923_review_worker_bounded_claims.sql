-- Bound backlog intake and join current fingerprints before reading case JSON.
-- A timed-out claim rolls back intake and leases together, so an unbounded
-- insert can otherwise repeat the same work on every scheduled run.
do $patch$
declare
 definition text := pg_get_functiondef('public.claim_jev_review_jobs(integer)'::regprocedure);
 seed_anchor text := 'on conflict (case_id) do update';
 active_join text := $join$from public.admin_review_automation_jobs j
    join public.admin_review_cases c on c.id = j.case_id
    where c.active and c.fingerprint = j.fingerprint$join$;
 due_checks text := $checks$
      and j.status in ('queued', 'retry', 'blocked', 'preview')
      and j.next_attempt_at <= now()
      and not api_private.review_job_needs_input(j.status,j.attempts,j.outcome)$checks$;
begin
 if strpos(definition,seed_anchor)=0 or strpos(definition,'with eligible as (')=0
  or strpos(definition,active_join)=0 or strpos(definition,due_checks||E'\n  ), due')=0 then
  raise exception 'Jev claim contract changed';
 end if;

 definition:=replace(definition,seed_anchor,
  'order by c.stage, c.created_at, c.id limit 128'||E'\n  '||seed_anchor);
 definition:=replace(definition,due_checks||E'\n  ), due',E'\n  ), due');
 definition:=replace(definition,'with eligible as (',$matching$with matching as materialized (
    select j.case_id, j.fingerprint, j.attempts, j.next_attempt_at, c.created_at
    from public.admin_review_automation_jobs j
    join public.admin_review_cases c on c.id = j.case_id and c.fingerprint = j.fingerprint
    where c.active
      and j.status in ('queued', 'retry', 'blocked', 'preview')
      and j.next_attempt_at <= now()
      and not api_private.review_job_reason_needs_input(j.status,j.attempts,j.review_block_reason)
  ), eligible as ($matching$);
 definition:=replace(definition,active_join,$join$from matching j
    cross join lateral (
      select c.item from public.admin_review_cases c where c.id=j.case_id offset 0
    ) c
    where true$join$);
 definition:=replace(definition,'j.attempts, c.created_at, c.id','j.attempts, j.created_at, j.case_id');
 definition:=replace(definition,'api_private.review_job_needs_input(j.status,j.attempts,j.outcome)',
  'api_private.review_job_reason_needs_input(j.status,j.attempts,j.review_block_reason)');
 execute definition;
end $patch$;
