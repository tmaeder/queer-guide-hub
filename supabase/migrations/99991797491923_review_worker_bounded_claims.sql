-- Keep the live 64-case intake and skip locked cases. Finish eligibility
-- checks on stored blocker reasons before reading the candidate case JSON.
do $patch$
declare
 definition text := regexp_replace(regexp_replace(
  pg_get_functiondef('public.claim_jev_review_jobs(integer)'::regprocedure),
  '/\*[\s\S]*?\*/','','g'),'--[^\n]*','','g');
 current_start integer := strpos(definition,'with current_jobs as materialized (');
 eligible_start integer := strpos(definition,'), eligible as (');
 lookup_anchor text := E'from current_jobs j\n    where true';
 due_checks text := $checks$
      and j.status in ('queued', 'retry', 'blocked', 'preview')
      and j.next_attempt_at <= now()
      and not api_private.review_job_needs_input(j.status,j.attempts,j.outcome)$checks$;
begin
 if current_start=0 or eligible_start<=current_start
  or strpos(definition,E'limit 64\n  for key share of c skip locked')=0
  or strpos(definition,lookup_anchor)=0 or strpos(definition,due_checks||E'\n  ), due')=0 then
  raise exception 'Jev claim contract changed';
 end if;

 definition:=substr(definition,1,current_start-1)||$matching$with current_jobs as materialized (
    select j.case_id, j.fingerprint, j.attempts, j.next_attempt_at,
           c.created_at, c.review_queue_type
    from public.admin_review_cases c
    join public.admin_review_automation_jobs j on j.case_id=c.id and j.fingerprint=c.fingerprint
    where c.active and j.status in ('queued', 'retry', 'blocked', 'preview')
      and j.next_attempt_at <= now()
      and not api_private.review_job_reason_needs_input(j.status,j.attempts,j.review_block_reason)
  $matching$||substr(definition,eligible_start);
 definition:=replace(definition,due_checks||E'\n  ), due',E'\n  ), due');
 definition:=replace(definition,lookup_anchor,$join$from current_jobs j
    cross join lateral (
      select candidate.item from public.admin_review_cases candidate where candidate.id=j.case_id offset 0
    ) c
    where true$join$);
 definition:=replace(definition,'coalesce(j.item#>>','coalesce(c.item#>>');
 definition:=replace(definition,'api_private.review_job_needs_input(j.status,j.attempts,j.outcome)',
  'api_private.review_job_reason_needs_input(j.status,j.attempts,j.review_block_reason)');
 execute definition;
end $patch$;
