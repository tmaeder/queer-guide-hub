-- Poll during initial coverage so a worker finishing just after the minute
-- boundary need not miss a whole cycle. The runtime still deduplicates each job.
create or replace function public.job_body_directory_social_rotation() returns jsonb
language sql stable security invoker set search_path='' as $$
 select case
 when exists(select from public.runtime_jobs where dedupe_key='automation:directory_social_rotation'
    and (status in ('queued','running') or created_at>now()-interval '55 seconds')) then null
 when exists(select from public.directory_social_checks where checked_at is null and due_at<=now())
   then '{"sweep":true}'::jsonb
 when extract(minute from now())::int%4=0 and exists(select from public.directory_social_checks where due_at<=now())
   then '{}'::jsonb end
$$;

create or replace function public.job_body_directory_social_initial() returns jsonb
language sql stable security invoker set search_path='' as $$
 select case when exists(select from public.admin_automations where slug='directory_social_rotation' and enabled)
   and not exists(select from public.runtime_jobs where dedupe_key='automation:directory_social_initial'
     and (status in ('queued','running') or created_at>now()-interval '55 seconds'))
   and exists(select from public.directory_social_checks where checked_at is null and due_at<=now())
   then '{"sweep":true}'::jsonb end
$$;

update public.admin_automations set schedule='15 seconds'
where slug in ('directory_social_rotation','directory_social_initial');

select cron.schedule(slug,schedule,action->>'command') from public.admin_automations
where slug in ('directory_social_rotation','directory_social_initial') and enabled;

-- A reviewed last-service date is a request to look again, never an automatic closure.
do $migration$
declare previous text:=pg_get_functiondef('public.directory_review_candidates()'::regprocedure);
 updated text;
begin
 updated:=replace(previous,$old$or q.details#>>'{research,evidence}' is distinct from q.details->>'evidence'$old$,
 $new$or q.details#>>'{research,evidence}' is distinct from q.details->>'evidence'
      or (q.status='pending' and q.details ? 'recheck_after'
          and (q.details->>'recheck_after')::timestamptz<=now()
          and (q.details#>>'{research,checked_at}')::timestamptz<(q.details->>'recheck_after')::timestamptz)$new$);
 if updated=previous then raise exception 'Unexpected candidate definition';end if;
 execute updated;
end $migration$;
