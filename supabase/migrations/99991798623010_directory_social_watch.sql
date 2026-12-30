-- No public exposure or changes to publication status.
create table public.directory_social_checks(
 kind text not null check(kind in ('venue','organization')),entity_id uuid not null,
 due_at timestamptz not null default now(),checked_at timestamptz, evidence jsonb,
 primary key(kind,entity_id));

create index directory_social_due on public.directory_social_checks(due_at,entity_id);

alter table public.directory_social_checks enable row level security;

revoke all on public.directory_social_checks from public,anon,authenticated;

grant select,update on public.directory_social_checks to service_role;

create view api_private.directory_social_scope with (security_invoker=true) as
 select 'venue'::text kind,v.id entity_id,v.name,v.city,v.website,
   v.social_links::jsonb social,v.instagram, v.country_id
 from public.venues v where v.review_status='approved' and v.closed_at is null and v.duplicate_of_id is null
 and not v.safety_gated and not v.gated_location_private
 union all
 select 'organization',o.id,o.name,coalesce(c.name,o.city_raw),o.website,o.social::jsonb,null,o.country_id
 from public.organizations o left join public.cities c on c.id=o.city_id
 where o.status='active' and not o.is_defunct and o.duplicate_of_id is null
 and not o.safety_gated and not o.gated_location_private;

grant select on api_private.directory_social_scope to service_role;

create function api_private.refresh_directory_social_scope() returns void language plpgsql security invoker set search_path='' as $$
begin
 delete from public.directory_social_checks d where not exists(
   select from api_private.directory_social_scope s where (s.kind,s.entity_id)=(d.kind,d.entity_id));
 insert into public.directory_social_checks(kind,entity_id,due_at)
 select kind,entity_id,now()-case when social ? 'bluesky' or social ? 'youtube' then interval '2 hours'
   when social<>'{}'::jsonb or instagram is not null then interval '1 hour' else interval '0' end
 from api_private.directory_social_scope on conflict do nothing;
end $$;

revoke all on function api_private.refresh_directory_social_scope() from public,anon,authenticated;

select api_private.refresh_directory_social_scope();

create function public.directory_social_batch() returns table(kind text,entity_id uuid,name text,city text,website text,
 social jsonb,instagram text,country_code text,recent_activity boolean,lease timestamptz)
language sql security invoker set search_path='' as $$
 with due as materialized (
 select d.kind,d.entity_id from public.directory_social_checks d where d.due_at<=now()
 order by d.due_at,d.entity_id limit 12 for update skip locked
 ), leased as (
 update public.directory_social_checks d set due_at=now()+interval '10 minutes'
 from due q where (q.kind,q.entity_id)=(d.kind,d.entity_id)
 returning d.kind,d.entity_id,d.due_at
 )
 select s.kind,s.entity_id,s.name::text,s.city::text,s.website::text,s.social,s.instagram::text,c.code::text,
 exists(select from public.events e where
 ((s.kind='venue' and e.venue_id=s.entity_id) or (s.kind='organization' and e.organizer_id=s.entity_id))
 and e.start_date between now()-interval '180 days' and now()+interval '90 days'
 and e.is_public and not e.safety_gated and not e.gated_location_private and e.duplicate_of_id is null
 and e.review_status='approved' and e.status='published'),l.due_at
 from leased l join api_private.directory_social_scope s using(kind,entity_id)
 left join public.countries c on c.id=s.country_id
$$;

revoke all on function public.directory_social_batch() from public,anon,authenticated;

grant execute on function public.directory_social_batch() to service_role;

select cron.schedule('directory_social_inventory','37 2 * * *','select api_private.refresh_directory_social_scope()');

insert into public.admin_automations(slug,name,description,managed_by,enabled,trigger,conditions,action,schedule,lifecycle_state)
values ('directory_social_rotation','Directory public social checks',
 'Rotate public listings through official links, public profile metadata, feeds, archives, events and news. Evidence only.',
 'system',true,'{"type":"schedule"}','[]',
 jsonb_build_object('type','cron','jobname','directory_social_rotation',
 'command',$cmd$select public.job_enqueue_automation('directory_social_rotation')$cmd$,
 'job','{"kind":"invoke_function","function":"directory-review-research","timeout_ms":100000,
 "max_attempts":1,"body":{"mode":"social_rotation"}}'::jsonb),
 '*/4 * * * *','active');

select cron.schedule(slug,schedule,action->>'command') from public.admin_automations
where slug='directory_social_rotation' and enabled;
