set local lock_timeout='3s';

create table if not exists api_private.directory_decisions(
 kind text not null check(kind in ('venue','organization')), entity_id uuid not null,
 verdict text not null check(verdict in ('unchecked','supported','review','unsupported')),
 evidence jsonb not null default '{}', locked boolean not null default false,
 revision integer not null default 1, checked_at timestamptz not null default now(),
 primary key(kind,entity_id)
);
create table if not exists api_private.directory_history(
 kind text,entity_id uuid,previous jsonb,changed_at timestamptz default now(),actor uuid
);
create table if not exists api_private.directory_trust(
 user_id uuid primary key references auth.users(id) on delete cascade,
 trusted boolean not null,changed_by uuid not null,changed_at timestamptz default now()
);
create table if not exists api_private.directory_spots(
 venue_id uuid primary key references public.venues(id) on delete cascade,
 label text not null, precision_digits integer not null check(precision_digits between 1 and 3),
 approved_by uuid not null,approved_at timestamptz default now()
);
revoke all on api_private.directory_decisions,api_private.directory_history,api_private.directory_trust,
 api_private.directory_spots from public, anon, authenticated;

create or replace function api_private.directory_log() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into api_private.directory_history(kind,entity_id,previous,actor)
 values(new.kind,new.entity_id,to_jsonb(old),auth.uid());
 return new;
end $$;
revoke all on function api_private.directory_log() from public,anon,authenticated;
drop trigger if exists directory_log on api_private.directory_decisions;
create trigger directory_log after insert or update on api_private.directory_decisions
for each row execute function api_private.directory_log();

create or replace function api_private.directory_intake() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into api_private.directory_decisions(kind,entity_id,verdict)
 values(tg_argv[0],new.id,'unchecked') on conflict do nothing;
 return new;
end $$;
revoke all on function api_private.directory_intake() from public,anon,authenticated;
drop trigger if exists directory_intake on public.venues;
create trigger directory_intake after insert on public.venues for each row
 execute function api_private.directory_intake('venue');
drop trigger if exists directory_intake on public.organizations;
create trigger directory_intake after insert on public.organizations for each row
 execute function api_private.directory_intake('organization');

-- Existing rows enter the gate as each cohort is evaluated. New rows default to hidden.
create or replace function api_private.directory_visible(k text,i uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select not exists(select 1 from api_private.directory_decisions d where d.kind=k
 and d.entity_id=i and d.verdict<>'supported')
$$;
revoke all on function api_private.directory_visible(text,uuid) from public;
grant execute on function api_private.directory_visible(text,uuid) to anon,authenticated,service_role;

insert into api_private.directory_decisions(kind,entity_id,verdict,evidence,locked)
 select 'venue',id,'unsupported',enrichment_status->'directory_evidence',true
 from public.venues where enrichment_status ? 'directory_evidence' and review_status='archived'
 on conflict do nothing;

drop policy if exists directory_evidence_hold on public.venues;
create policy directory_evidence_hold on public.venues as restrictive for select to anon,authenticated
 using ((select api_private.is_admin(auth.uid())) or
 (category is distinct from 'cruising' and api_private.directory_visible('venue',id)));
drop policy if exists directory_evidence_hold on public.organizations;
create policy directory_evidence_hold on public.organizations as restrictive for select to anon,authenticated
 using ((select api_private.is_admin(auth.uid())) or api_private.directory_visible('organization',id));

-- This definer RPC bypasses table RLS, so filter before counting and paginating.
do $patch$
declare body text:=pg_get_functiondef('api_private.list_spots(text,text,text,uuid,integer,integer)'::regprocedure);
begin
 if strpos(body,'api_private.directory_visible')=0 then
  body:=replace(body,'and v.duplicate_of_id is null',
   $q$and v.category is distinct from 'cruising' and api_private.directory_visible('venue',v.id) and v.duplicate_of_id is null$q$);
  body:=replace(body,'and o.status = ''active''',
   $q$and api_private.directory_visible('organization',o.id) and o.status = 'active'$q$);
  if strpos(body,'directory_visible(''organization''')=0 or strpos(body,'directory_visible(''venue''')=0
   then raise exception 'unexpected list_spots definition'; end if;
  execute body;
 end if;
end $patch$;

-- Only public event details may obtain an unlinked fallback. Never expose venue IDs or contact data.
create or replace function api_private.event_place(p_event uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('name',v.name,'address',v.address)
 from public.events e join public.venues v on v.id=e.venue_id
 where e.id=p_event and not e.safety_gated and not e.gated_location_private and e.is_public and e.review_status='approved' and e.status in ('active','completed')
 and e.duplicate_of_id is null and v.review_status='approved' and v.duplicate_of_id is null
 and not v.safety_gated and not v.gated_location_private and v.category is distinct from 'cruising'
 and not coalesce(public.is_private_host_listing(v.booking_url,v.website),false)
 and not api_private.directory_visible('venue',v.id)
$$;
create or replace function public.directory_event_place(p_event uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select api_private.event_place(p_event) where exists(select from public.events where id=p_event)
$$;
revoke all on function api_private.event_place(uuid),public.directory_event_place(uuid) from public;
grant execute on function api_private.event_place(uuid),public.directory_event_place(uuid) to anon,authenticated,service_role;

create or replace function api_private.directory_trusted(member uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from auth.users u where u.id=member and (u.banned_until is null or u.banned_until<now())
 and not exists(select from public.user_risk_flags f where f.user_id=u.id and f.resolved_at is null
 and (f.expires_at is null or f.expires_at>now()))
 and not exists(select from public.moderation_flags m where m.resolved_at is null
 and (m.content_id::text=u.id::text or exists(select from public.community_submissions c
 where c.submitted_by=u.id and m.content_id::text in (c.id::text,c.promoted_to_id::text))))
 and coalesce((select t.trusted from api_private.directory_trust t where t.user_id=u.id),
 u.created_at<=now()-interval '30 days' and
 (select count(distinct c.promoted_to_id) from public.community_submissions c
  where c.submitted_by=u.id and c.status='approved' and c.content_type in ('event','venue','organization','hotel','place'))>=5))
$$;
revoke all on function api_private.directory_trusted(uuid) from public,anon,authenticated;

create or replace function api_private.directory_admin(action text,target uuid,params jsonb) returns void
language plpgsql security definer set search_path='' as $$
begin
 if api_private.is_admin(auth.uid()) is not true then raise exception 'admin required'; end if;
 if action='trust' then
  insert into api_private.directory_trust(user_id,trusted,changed_by) values(target,(params->>'trusted')::boolean,auth.uid())
  on conflict(user_id) do update set trusted=excluded.trusted,changed_by=auth.uid(),changed_at=now();
 elsif action='spot' then
  if not exists(select from public.venues where id=target and category='cruising' and review_status='approved')
    or nullif(trim(params->>'label'),'') is null then raise exception 'invalid spot';end if;
  insert into api_private.directory_spots(venue_id,label,precision_digits,approved_by)
  values(target,params->>'label',(params->>'digits')::integer,auth.uid()) on conflict(venue_id) do update
  set label=excluded.label,precision_digits=excluded.precision_digits,approved_by=auth.uid(),approved_at=now();
 elsif action='withdraw_spot' then
  delete from api_private.directory_spots where venue_id=target;
  insert into api_private.directory_decisions(kind,entity_id,verdict,evidence,locked)
  values('venue',target,'unsupported','{"basis":"withdrawn_spot"}',true)
  on conflict(kind,entity_id) do update set verdict='unsupported',locked=true,evidence=excluded.evidence,
    revision=api_private.directory_decisions.revision+1,checked_at=now();
 elsif action in ('venue','organization') and nullif(trim(params->>'reason'),'') is not null then
  insert into api_private.directory_decisions(kind,entity_id,verdict,evidence,locked)
  values(action,target,params->>'verdict',params,true)
  on conflict(kind,entity_id) do update set verdict=excluded.verdict,evidence=excluded.evidence,
   locked=true,checked_at=now(),revision=api_private.directory_decisions.revision+1;
  update public.review_queue set status='resolved',resolved_by=auth.uid(),resolved_at=now()
   where review_type='directory_evidence' and entity_type=action and entity_id=target and status='pending';
 else raise exception 'invalid decision'; end if;
end $$;
create or replace function public.directory_admin(action text,target uuid,params jsonb) returns void
language sql security invoker set search_path='' as $$ select api_private.directory_admin(action,target,params) $$;
revoke all on function api_private.directory_admin(text,uuid,jsonb),public.directory_admin(text,uuid,jsonb) from public,anon;
grant execute on function api_private.directory_admin(text,uuid,jsonb),public.directory_admin(text,uuid,jsonb) to authenticated;

-- Bounds and ordering only operate on the moderated representation.
create or replace function api_private.cruising_spots_search(
 p_search text default null,p_west double precision default null,p_south double precision default null,
 p_east double precision default null,p_north double precision default null,p_mapped_only boolean default false,
 p_limit integer default 40,p_offset integer default 0)
returns table(id uuid,slug text,name text,description text,address text,city text,state text,country text,
 latitude double precision,longitude double precision,verified boolean,total_count bigint)
language sql stable security definer set search_path='' as $$
 with allowed as materialized (
 select v.id,s.label,v.city,v.state,v.country,
 round(v.latitude::numeric,s.precision_digits)::float8 lat,
 round(v.longitude::numeric,s.precision_digits)::float8 lng
 from api_private.directory_spots s join public.venues v on v.id=s.venue_id
 where v.category='cruising' and v.review_status='approved' and v.duplicate_of_id is null
 and v.closed_at is null and not v.gated_location_private
 and exists(select from public.profiles p where p.user_id=auth.uid()
 and p.date_of_birth<=current_date-interval '18 years')
 )
 select a.id,a.id::text,a.label,null::text,null::text,a.city,a.state,a.country,a.lat,a.lng,true,count(*) over()
 from allowed a where (p_search is null or concat_ws(' ',a.label,a.city,a.state,a.country) ilike '%'||p_search||'%')
 and (not p_mapped_only or (a.lat is not null and a.lng is not null))
 and (p_south is null or a.lat>=p_south) and (p_north is null or a.lat<=p_north)
 and (p_west is null or p_east is null or
 (p_west<=p_east and a.lng between p_west and p_east) or (p_west>p_east and (a.lng>=p_west or a.lng<=p_east)))
 order by a.label,a.id limit greatest(1,least(coalesce(p_limit,40),1200)) offset greatest(0,p_offset)
$$;
revoke all on function api_private.cruising_spots_search(text,float8,float8,float8,float8,boolean,integer,integer) from public,anon;
grant execute on function api_private.cruising_spots_search(text,float8,float8,float8,float8,boolean,integer,integer) to authenticated;

create or replace function public.directory_submission_allowed(submission uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from public.community_submissions c
 where c.id=submission and c.content_type in ('venue','organization','hotel','place')
 and api_private.directory_trusted(c.submitted_by)
 and lower(coalesce(c.data->>'category',''))<>'cruising'
 and lower(coalesce(c.data->>'safety_gated','false'))='false'
 and length(trim(coalesce(c.data->>'relevance_reason','')))>=1)
$$;
revoke all on function public.directory_submission_allowed(uuid) from public,anon,authenticated;
grant execute on function public.directory_submission_allowed(uuid) to service_role;

create or replace function public.directory_staging_holds(ids uuid[]) returns table(id uuid)
language sql stable security definer set search_path='' as $$
 select s.id from public.ingestion_staging s
 where s.id=any(ids) and s.target_table in ('venues','organizations') and s.reviewed_by is null
 and (lower(coalesce(s.normalized_data->>'category',s.raw_data->>'category',''))='cruising'
 or (s.source_type like 'community-%' and not exists(select from public.community_submissions c
 where c.id::text=s.raw_data->>'_submission_id' and public.directory_submission_allowed(c.id))))
$$;
revoke all on function public.directory_staging_holds(uuid[]) from public,anon,authenticated;
grant execute on function public.directory_staging_holds(uuid[]) to service_role;

-- A community endorsement is tied to an approved contribution, never a client-supplied member ID.
create or replace function api_private.directory_recommendation() returns trigger
language plpgsql security definer set search_path='' as $$
declare k text; trusted boolean; members int;
begin
 if new.status is distinct from 'approved' or new.promoted_to_id is null or new.submitted_by is null
 or new.content_type not in ('venue','place','hotel','organization')
 or nullif(trim(new.data->>'relevance_reason'),'') is null then return new; end if;
 k:=case when new.content_type='organization' then 'organization' else 'venue' end;
 if k='venue' and not exists(select from public.venues v where v.id=new.promoted_to_id
 and v.category is distinct from 'cruising' and not v.safety_gated) then return new;end if;
 select count(distinct c.submitted_by),bool_or(api_private.directory_trusted(c.submitted_by))
 into members,trusted from public.community_submissions c where c.promoted_to_id=new.promoted_to_id
 and c.content_type in ('venue','place','hotel','organization') and c.status='approved'
 and (c.reviewed_by is not null or api_private.directory_trusted(c.submitted_by))
 and nullif(trim(c.data->>'relevance_reason'),'') is not null;
 if trusted or members>=2 or (new.reviewed_by is not null and new.content_type<>'hotel'
 and not exists(select from public.venues v where v.id=new.promoted_to_id and
 (v.category='hotel' or v.accommodation_type is not null))) then
 insert into api_private.directory_decisions(kind,entity_id,verdict,evidence)
 values(k,new.promoted_to_id,'supported',jsonb_build_object('basis','community','submission',new.id,'members',members))
 on conflict(kind,entity_id) do update set verdict='supported',evidence=excluded.evidence,checked_at=now(),
 revision=api_private.directory_decisions.revision+1 where not api_private.directory_decisions.locked;
 end if;
 return new;
end $$;
revoke all on function api_private.directory_recommendation() from public,anon,authenticated;
drop trigger if exists directory_recommendation on public.community_submissions;
create trigger directory_recommendation after insert or update of status,promoted_to_id,reviewed_by
on public.community_submissions for each row execute function api_private.directory_recommendation();

create or replace function public.directory_research_batch()
returns table(kind text,entity_id uuid,revision integer,name text,website text,city text,modified timestamptz)
language sql stable security definer set search_path='' as $$
 select d.kind,d.entity_id,d.revision,coalesce(v.name,o.name),coalesce(v.website,o.website),
 coalesce(v.city,o.city_raw),coalesce(v.updated_at,o.updated_at)
 from api_private.directory_decisions d
 left join public.venues v on d.kind='venue' and d.entity_id=v.id
 left join public.organizations o on d.kind='organization' and d.entity_id=o.id
 where not d.locked and d.verdict='unchecked'
 and (d.evidence->>'basis' is distinct from 'retry' or d.checked_at<now()-interval '24 hours')
 and ((v.review_status='approved' and v.duplicate_of_id is null and not v.safety_gated
 and not v.gated_location_private and v.category is distinct from 'cruising' and api_private.directory_source_allowed(v.data_source,v.website)
 and not coalesce(public.is_private_host_listing(v.booking_url,v.website),false))
 or (o.status='active' and api_private.directory_source_allowed(null,o.website) and not o.safety_gated and not o.gated_location_private and o.duplicate_of_id is null))
 order by d.checked_at,d.entity_id limit 4
$$;

create or replace function public.directory_research_save(snapshot jsonb,result jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare candidate record;
begin
 perform 1 from api_private.directory_decisions where kind=snapshot->>'kind' and entity_id=(snapshot->>'entity_id')::uuid for update;
 select * into candidate from public.directory_research_batch() b where b.entity_id=(snapshot->>'entity_id')::uuid
 and b.kind=snapshot->>'kind' and b.revision=(snapshot->>'revision')::integer
 and b.modified is not distinct from (snapshot->>'modified')::timestamptz;
 if not found then return false;end if;
 if result->>'verdict'='supported' and (result->>'source' is distinct from candidate.website
 or nullif(result->>'quote','') is null) then raise exception 'missing evidence';end if;
 update api_private.directory_decisions set verdict=result->>'verdict',evidence=result,
 revision=revision+1,checked_at=now() where kind=candidate.kind and entity_id=candidate.entity_id;
 if result->>'verdict'='review' then
 insert into public.review_queue(entity_type,entity_id,review_type,status,details)
 select candidate.kind,candidate.entity_id,'directory_evidence','pending',result
 where not exists(select from public.review_queue where entity_type=candidate.kind
 and entity_id=candidate.entity_id and status='pending' and review_type='directory_evidence');
 end if;
 return true;
end $$;
revoke all on function public.directory_research_batch(),public.directory_research_save(jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.directory_research_batch(),public.directory_research_save(jsonb,jsonb) to service_role;

drop policy if exists directory_submission_integrity on public.community_submissions;
create policy directory_submission_integrity on public.community_submissions as restrictive for insert to authenticated
 with check (content_type not in ('venue','organization','hotel','place','event') or
 (status='pending' and reviewed_by is null and promoted_to_id is null) or (select api_private.is_admin(auth.uid())));

create or replace function api_private.directory_programme() returns integer
language plpgsql security definer set search_path='' as $$
declare changed int;
begin
 with programme as materialized (
 select e.venue_id,date_trunc('month',e.start_date at time zone coalesce(z.name,'UTC')) as month,
 date_trunc('month',now() at time zone coalesce(z.name,'UTC')) as current_month,
 e.is_recurring and nullif(trim(e.recurrence_rule::text),'') is not null as series
 from public.events e join public.venues v on e.venue_id=v.id
 left join pg_timezone_names z on z.name=coalesce(e.timezone,v.timezone)
 where e.review_status='approved' and e.status in ('completed','active') and e.is_public
 and not e.safety_gated and not e.gated_location_private and e.duplicate_of_id is null
 and v.review_status='approved' and v.category is distinct from 'cruising' and not v.safety_gated
 and not v.gated_location_private and v.duplicate_of_id is null and v.closed_at is null
 and e.start_date>=date_trunc('month',now())-interval '11 months 2 days'
 and (e.title ~* '\m(gay|queer|lesbian|lgbt[qia+]*|transgender|schwul|lesbisch)\M'
 or e.description ~* '\m(queer (community|party|night)|gay (community|night)|LGBTQ[IA+]*)\M')
 ), qualified as (
 select venue_id,count(distinct month) months,bool_or(series) series from programme
 where month between current_month-interval '11 months' and current_month
 group by venue_id having count(distinct month)>=3 or bool_or(series)
 ), expired as (
 update api_private.directory_decisions d set verdict='unchecked',revision=revision+1,checked_at=now(),
 evidence='{}' where d.kind='venue' and not d.locked and d.evidence->>'basis'='programme'
 and not exists(select from qualified q where q.venue_id=d.entity_id)
 )
 insert into api_private.directory_decisions(kind,entity_id,verdict,evidence)
 select 'venue',venue_id,'supported',jsonb_build_object('basis','programme','months',months,'series',series)
 from qualified on conflict(kind,entity_id) do update set verdict='supported',evidence=excluded.evidence,
 checked_at=now(),revision=api_private.directory_decisions.revision+1
 where not api_private.directory_decisions.locked and api_private.directory_decisions.verdict<>'supported';
 get diagnostics changed=row_count;
 return changed;
end $$;
revoke all on function api_private.directory_programme() from public,anon,authenticated;

create or replace function api_private.directory_pending()
returns table(kind text,entity_id uuid,name text,evidence jsonb)
language plpgsql stable security definer set search_path='' as $$
begin
 if api_private.is_admin(auth.uid()) is not true then raise exception 'admin required';end if;
 return query select d.kind,d.entity_id,coalesce(v.name,o.name),d.evidence
 from api_private.directory_decisions d left join public.venues v on d.kind='venue' and v.id=d.entity_id
 left join public.organizations o on d.kind='organization' and o.id=d.entity_id
 where d.verdict='review' and not d.locked order by d.checked_at limit 30;
 return query select 'spot'::text,v.id,v.name::text,jsonb_build_object('basis',v.city,'quote',left(v.description,500))
 from public.venues v where v.category='cruising' and v.review_status='approved' and v.duplicate_of_id is null
 and v.closed_at is null and not v.gated_location_private
 and not exists(select from api_private.directory_spots a where a.venue_id=v.id)
 and not exists(select from api_private.directory_decisions d where d.kind='venue' and d.entity_id=v.id and d.locked)
 order by v.created_at desc,v.id limit 30;
end $$;
create or replace function public.directory_pending()
returns table(kind text,entity_id uuid,name text,evidence jsonb)
language sql stable security invoker set search_path='' as $$select * from api_private.directory_pending()$$;
revoke all on function api_private.directory_pending(),public.directory_pending() from public,anon;
grant execute on function api_private.directory_pending(),public.directory_pending() to authenticated;

-- Refresh expired evidence without allowing ordinary imports to change a verdict.
create or replace function api_private.directory_refresh() returns void
language plpgsql security definer set search_path='' as $$
begin
 perform api_private.directory_programme();
 -- Backfill only as quickly as the research queue can drain.
 if exists(select from public.admin_automations where slug='directory_evidence' and enabled)
 and (select count(*) from api_private.directory_decisions where verdict='unchecked'
 and evidence->>'basis'='backfill') < 100 then
  insert into api_private.directory_decisions(kind,entity_id,verdict,evidence)
  select k,i,'unchecked','{"basis":"backfill"}'::jsonb from (
   (select 'venue' k,v.id i from public.venues v where v.review_status='approved'
    and v.duplicate_of_id is null and v.closed_at is null and not v.safety_gated and not v.gated_location_private
    and v.category is distinct from 'cruising' and api_private.directory_source_allowed(v.data_source,v.website)
    and not coalesce(public.is_private_host_listing(v.booking_url,v.website),false)
    and not exists(select from api_private.directory_decisions d where d.kind='venue' and d.entity_id=v.id)
    order by v.verified,v.quality_score,v.id limit 60)
   union all
   (select 'organization',o.id from public.organizations o where o.status='active' and api_private.directory_source_allowed(null,o.website)
    and o.duplicate_of_id is null and not o.safety_gated and not o.gated_location_private
    and not exists(select from api_private.directory_decisions d where d.kind='organization' and d.entity_id=o.id)
    order by o.completeness_score,o.id limit 20)
  ) cohort on conflict do nothing;
 end if;
 update api_private.directory_decisions d set verdict='unchecked',checked_at=now(),
 revision=d.revision+1 where not locked and verdict='unsupported' and checked_at<now()-interval '90 days';
end $$;
revoke all on function api_private.directory_refresh() from public,anon,authenticated;

-- Start with non-sensitive generic map imports. Existing event IDs and source metadata are retained.
insert into api_private.directory_decisions(kind,entity_id,verdict,evidence)
 select 'venue',v.id,'unchecked',jsonb_build_object('basis','tomtom','source',v.data_source)
 from public.venues v where v.data_source='tomtom' and v.duplicate_of_id is null
 and not v.safety_gated and not v.gated_location_private and v.review_status='approved'
 and v.category is distinct from 'cruising' and v.closed_at is null
 and v.verified_by is null and v.verification_source is null
 on conflict do nothing;
select api_private.directory_programme();

insert into public.admin_automations(slug,name,description,managed_by,enabled,trigger,conditions,action,schedule,lifecycle_state)
values ('directory_evidence','Directory evidence','Check public venue and organization websites for explicit evidence.',
 'system',true,'{"type":"schedule"}','[]',
 jsonb_build_object('type','cron','jobname','directory_evidence',
 'command',$cmd$select public.job_enqueue_automation('directory_evidence')$cmd$,
 'job','{"kind":"invoke_function","function":"directory-evidence","timeout_ms":100000,
 "max_attempts":1,"body":{}}'::jsonb),
 '7,22,37,52 * * * *','active')
on conflict(slug) do nothing;
select cron.schedule(slug,schedule,action->>'command') from public.admin_automations
 where slug='directory_evidence' and enabled;
select cron.schedule('directory_programme','17 2 * * *','select api_private.directory_refresh()');

-- Owner-executed readers skip RLS. Apply the same restriction to their inputs before LIMIT.
create or replace view api_private.directory_venues with (security_invoker=true) as
 select v.* from public.venues v where v.category is distinct from 'cruising'
 and api_private.directory_visible('venue',v.id);
create or replace view api_private.directory_organizations with (security_invoker=true) as
 select o.* from public.organizations o where api_private.directory_visible('organization',o.id);
revoke all on api_private.directory_venues,api_private.directory_organizations from public,anon,authenticated;
do $readers$
declare f record; updated text;
begin
 for f in select p.proname,pg_get_functiondef(p.oid) as definition
 from pg_proc p where p.prosecdef and p.prokind='f'
 and p.pronamespace in ('public'::regnamespace,'api_private'::regnamespace)
 and p.proname in ('nearby_map_points','get_organization','rpc_venues_ranked',
   'get_shared_trip_view','get_trending_entities','guides_recommend')
 loop
  updated:=regexp_replace(f.definition,'(from|join)\s+(public\.)?venues\s+v\M',
   '\1 api_private.directory_venues v','gi');
  updated:=regexp_replace(updated,'(from|join)\s+(public\.)?organizations\s+o\M',
   '\1 api_private.directory_organizations o','gi');
  if updated<>f.definition then execute updated; end if;
 end loop;
end $readers$;
