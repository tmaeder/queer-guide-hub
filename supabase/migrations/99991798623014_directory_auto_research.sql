-- Use only hard failures for the current URL. A newer link check takes precedence.
do $migration$
declare previous text:=pg_get_functiondef('api_private.directory_closure_watch()'::regprocedure);
 updated text;
begin
 updated:=replace(previous,$anchor$    -- A denial after a 404$anchor$,$insert$
    select s.kind,s.entity_id,'Website returned '||right(s.evidence->>'website',3),a.website
    from public.directory_social_checks s join active a on a.id=s.entity_id and a.kind=s.kind
    where s.evidence->>'website' in ('Publisher HTTP 404','Publisher HTTP 410')
      and s.evidence->>'checked_url'=a.website and s.checked_at>now()-interval '30 days'
      and not exists(select from public.content_link_checks c where c.entity_type=s.kind and c.entity_id=s.entity_id
        and c.field='website' and c.input_url=a.website and c.last_checked_at>s.checked_at and c.link_status='ok')
      and not exists(select from public.venues v where s.kind='venue' and v.id=s.entity_id
        and v.url_checked_at>s.checked_at and v.url_status='ok')
    union all
    -- A denial after a 404$insert$);
 if previous=updated then raise exception 'Unexpected watch definition'; end if;
 updated:=replace(updated,'and q.resolved_by is null and not exists (',
   $hold$and q.resolved_by is null and not coalesce((q.details->>'manual_hold')::boolean,false) and not exists ($hold$);
 execute updated;
end $migration$;

-- Include verified upcoming events linked through the organisation, too.
do $migration$
declare previous text:=pg_get_functiondef('public.directory_review_candidates()'::regprocedure);
 updated text;
begin
 updated:=replace(replace(previous,'v.id is not null and exists (','exists ('),
 'where e.venue_id=v.id and e.start_date','where ((v.id is not null and e.venue_id=v.id) or (o.id is not null and e.organizer_id=o.id)) and e.start_date');
 if position('where ((v.id is not null and e.venue_id=v.id)' in updated)=0 then raise exception 'Unexpected candidates definition';end if;
 execute updated;
end $migration$;

create function public.job_body_directory_research_due() returns jsonb
language sql stable security invoker set search_path='' as $$
 select case when exists(select from public.directory_review_candidates())
 then '{}'::jsonb end
$$;

revoke all on function public.job_body_directory_research_due() from public,anon,authenticated;

grant execute on function public.job_body_directory_research_due() to service_role;

select cron.schedule('directory_closure_watch','2,17,32,47 * * * *','select api_private.directory_closure_watch()');

update public.admin_automations set schedule='4-59/5 * * * *',
 action=jsonb_set(action,'{job,body_fn}','"job_body_directory_research_due"')
 where slug='directory_review_research';

select cron.schedule(slug,schedule,action->>'command') from public.admin_automations
 where slug='directory_review_research' and enabled;
