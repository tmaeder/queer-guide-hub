-- Match public, quality-passed publisher headlines and verified event links locally.
-- Keep Google retry state and timestamps independent. Context never decides closure.
create index if not exists directory_news_waiting on public.directory_social_checks(checked_at,entity_id)
 where evidence->>'newsStatus'='unavailable' and not (evidence ? 'local_sources');

create or replace function api_private.directory_local_sources() returns integer
language plpgsql security invoker set search_path='' as $$
declare saved integer;
begin
 if not pg_try_advisory_xact_lock(hashtext('directory_local_sources')) then return 0;end if;
 with batch as materialized (
   select d.kind,d.entity_id,d.checked_at,s.name,s.city
   from public.directory_social_checks d
   join api_private.directory_social_scope s using(kind,entity_id)
   where d.evidence->>'newsStatus'='unavailable' and not (d.evidence ? 'local_sources')
     and d.evidence->>'checked_url' is not distinct from s.website
   order by d.checked_at,d.entity_id limit 120 for update of d skip locked
 )
 update public.directory_social_checks d set evidence=d.evidence||jsonb_build_object('local_sources',
   jsonb_build_object('checked_at',now(),'news_eligible',coalesce(length(trim(b.city))>=2 and b.name ~ '[[:alnum:]]{3}',false),
    'articles',array(
      select a.url from public.news_articles a
      where length(trim(b.city))>=2 and b.name ~ '[[:alnum:]]{3}'
       and a.title ilike '%'||replace(replace(replace(b.name,'!','!!'),'%','!%'),'_','!_')||'%' escape '!'
       and a.published_at between now()-interval '180 days' and now()
       and a.quality_status='passed' and a.archived_at is null and a.duplicate_of_id is null
       and not coalesce(a.is_premium,false) and a.url like 'https://%'
       and strpos(lower(a.title||' '||coalesce(a.excerpt,'')),lower(trim(b.city)))>0
       order by a.published_at desc limit 3),
    'events',array(
      select e.id from public.events e where
       ((b.kind='venue' and e.venue_id=b.entity_id) or (b.kind='organization' and e.organizer_id=b.entity_id))
       and e.start_date between now()-interval '180 days' and now()+interval '90 days'
       and e.last_verified_at>now()-interval '30 days' and e.status='published'
       and e.review_status='approved' and e.is_public and not e.safety_gated
       and not e.gated_location_private and e.duplicate_of_id is null order by e.start_date desc limit 3)))
 from batch b where d.entity_id=b.entity_id and d.kind=b.kind and d.checked_at=b.checked_at;
 get diagnostics saved=row_count;
 return saved;
end $$;

revoke all on function api_private.directory_local_sources() from public,anon,authenticated;

select cron.schedule('directory-local-source-recovery','10 seconds',
 'select api_private.directory_local_sources()');

-- Advance only after quick successful sweeps. Preserve two slots and normal cadence.
CREATE OR REPLACE FUNCTION public.job_body_directory_social_initial()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select case when exists(select from public.admin_automations where slug='directory_social_rotation' and enabled)
   and not exists(select from public.runtime_jobs where dedupe_key='automation:directory_social_initial'
     and (status in ('queued','running') or created_at>now()-case
       when status='succeeded' and payload#>>'{body,sweep}'='true'
         and finished_at-started_at<interval '35 seconds' and attempts=1
         and result#>>'{body,deferred}'='0' then interval '38 seconds'
       when status='failed' or attempts>1 then interval '3 minutes'
       else interval '55 seconds' end))
   and exists(select from public.directory_social_checks where checked_at is null and due_at<=now())
   then '{"sweep":true}'::jsonb end
$function$;

CREATE OR REPLACE FUNCTION public.job_body_directory_social_rotation()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select case
 when exists(select from public.runtime_jobs where dedupe_key='automation:directory_social_rotation'
    and (status in ('queued','running') or created_at>now()-case
       when status='succeeded' and payload#>>'{body,sweep}'='true'
         and finished_at-started_at<interval '35 seconds' and attempts=1
         and result#>>'{body,deferred}'='0' then interval '38 seconds'
       when status='failed' or attempts>1 then interval '3 minutes'
       else interval '55 seconds' end)) then null
 when exists(select from public.directory_social_checks where checked_at is null and due_at<=now())
   then '{"sweep":true}'::jsonb
 when extract(minute from now())::int%4=0 and exists(select from public.directory_social_checks where due_at<=now())
   then '{}'::jsonb end
$function$;
