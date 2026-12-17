-- Bound job registration and filter stale jobs before ranking due reviews.
set local lock_timeout='5s';
do $patch$
declare
  definition text := pg_get_functiondef('public.claim_jev_review_jobs(integer)'::regprocedure);
  anchor text := E'    )\n  on conflict (case_id) do update';
  replacement text := E'    )\n  order by (c.review_confidence > 0.70) desc nulls last, c.created_at, c.id\n  limit 64\n  for key share of c skip locked\n  on conflict (case_id) do update';
begin
  if (length(definition) - length(replace(definition, anchor, ''))) <> length(anchor) then
    raise exception 'Review job registration changed';
  end if;
  definition := replace(definition, anchor, replacement);
  anchor := E'  with eligible as (\n';
  if strpos(definition, anchor) = 0 or strpos(definition, 'join public.admin_review_cases c on c.id = j.case_id') = 0 then
    raise exception 'Review job claim changed';
  end if;
  definition := replace(definition, anchor, E'  with current_jobs as materialized (\n    select j.case_id, j.fingerprint, j.status, j.attempts, j.next_attempt_at, j.outcome,\n           c.created_at, c.review_queue_type, c.item\n    from public.admin_review_cases c\n    join public.admin_review_automation_jobs j on j.case_id = c.id and j.fingerprint = c.fingerprint\n    where c.active and j.status in (''queued'', ''retry'', ''blocked'', ''preview'') and j.next_attempt_at <= now()\n  ), eligible as (\n');
  definition := replace(definition, E'    from public.admin_review_automation_jobs j\n    join public.admin_review_cases c on c.id = j.case_id\n    where c.active and c.fingerprint = j.fingerprint', E'    from current_jobs j\n    where true');
  definition := replace(definition, 'partition by c.item->>''queue_type''', 'partition by j.review_queue_type');
  definition := replace(definition, 'j.next_attempt_at, j.attempts, c.created_at, c.id', 'j.next_attempt_at, j.attempts, j.created_at, j.case_id');
  definition := replace(definition, 'coalesce(c.item#>>', 'coalesce(j.item#>>');
  execute definition;
end $patch$;