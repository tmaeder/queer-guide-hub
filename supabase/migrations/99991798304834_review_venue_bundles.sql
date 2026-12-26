-- One decision per venue instead of one per event date. On 2026-12-26, 3,204 upcoming events waited
-- for a venue link, but they name only 442 different places (venue name + city). Bundles are read
-- live from the source findings, so they never depend on the worklist refresh.
--
-- Matching evidence is official website, street address, name and earlier links. Distance is not
-- used: many events carry a city centroid, which is why exact matches such as "Eagle NYC" were sent
-- to review as "4.3 km away". Each link goes through admin_review_match_event_location, the same
-- function as a single decision, so there is one set of rules.
set local lock_timeout='5s';

create table if not exists api_private.review_venue_bundle_actions (
 id bigint generated always as identity primary key,
 batch_id uuid not null,
 event_id uuid not null,
 venue_id uuid not null,
 actor_id uuid not null,
 previous_event jsonb not null,
 review_ids uuid[] not null default '{}',
 issue_ids uuid[] not null default '{}',
 case_ids uuid[] not null default '{}',
 applied_at timestamptz not null default now(),
 undone_at timestamptz,
 unique(batch_id,event_id)
);
create index if not exists review_venue_bundle_actions_actor on api_private.review_venue_bundle_actions(actor_id,applied_at desc);
revoke all on api_private.review_venue_bundle_actions from public,anon,authenticated;
grant select on api_private.review_venue_bundle_actions to service_role;

-- Open venue findings, one row per event that can still be linked.
create or replace view api_private.review_venue_bundle_members with (security_invoker=true) as
select distinct on (e.id) e.id event_id,f.queue_type,f.item_id,e.title,e.start_date,e.timezone,e.updated_at,
 e.venue_name,public.dedup_despace(e.venue_name) name_key,e.address,e.city_id,e.country_id,e.city,e.country,
 coalesce(e.data_source,'unknown') source,e.series_key,e.website,e.ticket_url
from (
 select q.entity_id event_id,'general-review'::text queue_type,q.id item_id from public.review_queue q
 where q.status='pending' and q.entity_type='event' and q.review_type='venue_link_candidate'
 union all
 select i.event_id,'event-quality',i.id from public.event_quality_issues i
 where i.status='open' and i.issue_code='NAMED_VENUE_UNLINKED'
) f join public.events e on e.id=f.event_id
where e.duplicate_of_id is null and e.venue_id is null and e.landmark_id is null and e.location_kind='venue'
 and e.city_id is not null and e.country_id is not null and nullif(public.dedup_despace(e.venue_name),'') is not null
 and e.status not in ('completed','archived','cancelled') and e.review_status is distinct from 'archived'
 and coalesce(api_private.event_location_expires_at(e.start_date,e.end_date,e.timezone)>=now(),true)
order by e.id,(f.queue_type='general-review') desc,f.item_id;
revoke all on api_private.review_venue_bundle_members from public,anon,authenticated;

create or replace function api_private.assert_venue_bundle_admin() returns void
language plpgsql stable set search_path='' as $fn$
begin
 if auth.uid() is null or not coalesce(public.has_role_jwt('admin'::public.app_role),false) then
  raise exception 'Admin account required' using errcode='42501';end if;
end $fn$;
revoke all on function api_private.assert_venue_bundle_admin() from public,anon,authenticated;

create or replace function api_private.venue_bundle_street(p_address text) returns text
language sql immutable set search_path='' as $fn$
 -- "554 W 28th St (btwn 10th & 11th Ave), New York" and "554 W 28th St, New York, NY" share a street line.
 select case when line ~ '[0-9]' and line ~ '[[:alpha:]]' then
  nullif(btrim(regexp_replace(public.city_canonical_key(line),'[^[:alnum:]]+',' ','g')),'') end
 from (select btrim(substring(p_address from '^[^,(\n\r]+')) line) x
$fn$;
revoke all on function api_private.venue_bundle_street(text) from public,anon,authenticated;

create or replace function public.get_admin_review_venue_bundles(
 p_search text default null,p_source text default null,p_page integer default 1,p_per_page integer default 25)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare v_size integer:=least(greatest(coalesce(p_per_page,25),1),50);
 v_page integer:=least(greatest(coalesce(p_page,1),1),10000);
 v_search text:=lower(nullif(btrim(p_search),'')); v_result jsonb;
begin
 perform api_private.assert_venue_bundle_admin();
 with members as materialized (select * from api_private.review_venue_bundle_members),
 bundles as (
  select name_key,city_id,country_id,mode() within group(order by venue_name) venue_name,
   max(city) city,max(country) country,count(*)::integer events,
   count(distinct coalesce(series_key,event_id::text))::integer series,
   array_agg(distinct source order by source) sources,
   mode() within group(order by nullif(btrim(address),'')) address,
   count(distinct nullif(btrim(address),''))::integer addresses,
   min(start_date) first_start,max(start_date) last_start
  from members group by name_key,city_id,country_id
 ), filtered as (
  select * from bundles where (p_source is null or p_source=any(sources))
   and (v_search is null or position(v_search in lower(venue_name||' '||coalesce(city,'')||' '||coalesce(address,'')))>0)
 ), page as (
  select * from filtered order by events desc,name_key,city_id limit v_size offset (v_page-1)*v_size
 )
 select jsonb_build_object('page',v_page,'per_page',v_size,
  'total',(select count(*) from filtered),'events_total',(select coalesce(sum(events),0) from filtered),
  'sources',(select coalesce(jsonb_agg(jsonb_build_object('source',source,'events',n) order by n desc,source),'[]')
   from (select source,count(*) n from members group by source) s),
  'items',(select coalesce(jsonb_agg(to_jsonb(p)||jsonb_build_object('exact_matches',(
    select count(*) from public.venues v where v.city_id=p.city_id and v.country_id=p.country_id
     and v.duplicate_of_id is null and v.closed_at is null and coalesce(v.review_status,'')<>'archived'
     and public.dedup_despace(v.name)=p.name_key)) order by p.events desc,p.name_key,p.city_id),'[]') from page p))
 into v_result;
 return v_result;
end $fn$;

create or replace function public.get_admin_review_venue_bundle(p_name_key text,p_city_id uuid,p_search text default null)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare v_members jsonb; v_candidates jsonb; v_country uuid; v_addresses text[]; v_hosts text[]; v_name text;
 v_search text:=lower(nullif(btrim(p_search),''));
begin
 perform api_private.assert_venue_bundle_admin();
 select coalesce(jsonb_agg(jsonb_build_object('event_id',m.event_id,'title',m.title,'start_date',m.start_date,
   'timezone',m.timezone,'updated_at',m.updated_at,'venue_name',m.venue_name,'address',m.address,'source',m.source,
   'series_key',m.series_key,'source_url',s.url) order by m.title,m.start_date,m.event_id),'[]'),
  (array_agg(m.country_id))[1],mode() within group(order by m.venue_name),
  array_agg(distinct api_private.venue_bundle_street(m.address)) filter (where api_private.venue_bundle_street(m.address) is not null),
  array_agg(distinct h.host) filter (where h.host is not null)
 into v_members,v_country,v_name,v_addresses,v_hosts
 from (select * from api_private.review_venue_bundle_members
  where name_key=p_name_key and city_id=p_city_id order by start_date,event_id limit 1000) m
 left join lateral (select coalesce((select es.source_url from public.event_sources es where es.event_id=m.event_id
   and es.source_url is not null order by es.is_primary desc nulls last limit 1),m.website,m.ticket_url) url) s on true
 left join lateral (select nullif(regexp_replace(lower(substring(m.website from '^https?://([^/:?#]+)')),'^www\.',''),'') host) h on true;
 if v_country is null then return jsonb_build_object('members','[]'::jsonb,'candidates','[]'::jsonb);end if;

 with catalogue as materialized (
  select v.id,v.name,v.address,v.website,v.category,v.website_domain,public.dedup_despace(v.name) key,
   api_private.venue_bundle_street(v.address) street
  from public.venues v where v.city_id=p_city_id and v.country_id=v_country and v.duplicate_of_id is null
   and v.closed_at is null and coalesce(v.review_status,'')<>'archived'
 ), scored as (
  select c.*,c.key=p_name_key name_exact,
   coalesce(c.street=any(v_addresses),false) address_match,
   -- A domain several venues share (a chain, a ticket shop) identifies nobody.
   coalesce(c.website_domain=any(v_hosts) and (select count(*) from public.venues x
     where x.website_domain=c.website_domain and x.duplicate_of_id is null)<=2,false) website_match,
   extensions.similarity(lower(c.name),lower(v_name)) similarity
  from catalogue c
 ), chosen as (
  select * from scored where case when v_search is not null
   then position(v_search in lower(name||' '||coalesce(address,'')))>0
   else name_exact or address_match or website_match or similarity>=0.4 end
  order by website_match::int+address_match::int+name_exact::int desc,similarity desc,id limit 20
 ), evidenced as (
  select c.*,(select count(*) from public.events e where e.venue_id=c.id and e.duplicate_of_id is null
    and public.dedup_despace(e.venue_name)=p_name_key) earlier_links,
   (select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'name',o.name)),'[]') from chosen o where o.id<>c.id
     and (o.key=c.key or (o.street=c.street and extensions.similarity(lower(o.name),lower(c.name))>=0.4))) possible_duplicates
  from chosen c
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'address',address,'website',website,'category',category,
   'name_exact',name_exact,'address_match',address_match,'website_match',website_match,'earlier_links',earlier_links,
   'possible_duplicates',possible_duplicates)
  order by website_match::int+address_match::int+name_exact::int+(earlier_links>0)::int desc,earlier_links desc,similarity desc,id),'[]')
 into v_candidates from evidenced;
 return jsonb_build_object('name_key',p_name_key,'city_id',p_city_id,'venue_name',v_name,
  'members',v_members,'candidates',v_candidates);
end $fn$;

-- Links the selected events, one independent decision each. Stops before the API's statement
-- timeout and returns what is left, so the caller continues with the same batch id. An event counts
-- as linked only after its stored row is read back.
create or replace function public.decide_admin_review_venue_bundle(
 p_batch_id uuid,p_name_key text,p_city_id uuid,p_venue_id uuid,p_events jsonb)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare v_started timestamptz:=clock_timestamp(); r record; m record; prev public.events; stored uuid;
 v_reviews uuid[]; v_issues uuid[]; v_cases uuid[];
 v_done jsonb:='[]'; v_failed jsonb:='[]'; v_remaining jsonb:='[]';
begin
 perform api_private.assert_venue_bundle_admin();
 if p_batch_id is null or p_venue_id is null or jsonb_typeof(p_events) is distinct from 'array'
  or jsonb_array_length(p_events) not between 1 and 1000 then raise exception 'Choose a venue and at least one event';end if;
 if exists(select 1 from api_private.review_venue_bundle_actions a where a.batch_id=p_batch_id
  and (a.actor_id<>auth.uid() or a.venue_id<>p_venue_id or a.undone_at is not null)) then
  raise exception 'This batch belongs to another decision';end if;
 for r in select value item,ordinality n from jsonb_array_elements(p_events) with ordinality order by ordinality loop
  if clock_timestamp()>v_started+interval '4 seconds' then
   v_remaining:=v_remaining||jsonb_build_array(r.item);continue;end if;
  begin
   if exists(select 1 from api_private.review_venue_bundle_actions a where a.batch_id=p_batch_id and a.event_id=(r.item->>'event_id')::uuid) then
    v_done:=v_done||to_jsonb(r.item->>'event_id');continue;end if;
   select * into m from api_private.review_venue_bundle_members b where b.event_id=(r.item->>'event_id')::uuid;
   if not found or m.name_key is distinct from p_name_key or m.city_id is distinct from p_city_id then
    raise exception 'Event is no longer waiting for this venue';end if;
   select * into strict prev from public.events where id=m.event_id;
   select coalesce(array_agg(id),'{}') into v_reviews from public.review_queue where entity_type='event' and entity_id=m.event_id
    and review_type='venue_link_candidate' and status='pending';
   select coalesce(array_agg(id),'{}') into v_issues from public.event_quality_issues where event_id=m.event_id
    and issue_code='NAMED_VENUE_UNLINKED' and status='open';
   perform api_private.admin_review_match_event_location(m.queue_type,m.item_id,(r.item->>'updated_at')::timestamptz,'venue',p_venue_id);
   select venue_id into stored from public.events where id=m.event_id;
   if stored is distinct from p_venue_id then raise exception 'The venue link was not stored';end if;
   with closed as (update public.admin_review_cases set active=false,updated_at=now()
    where case_key='venue:'||m.event_id and active returning id)
   select coalesce(array_agg(id),'{}') into v_cases from closed;
   insert into api_private.review_venue_bundle_actions(batch_id,event_id,venue_id,actor_id,previous_event,review_ids,issue_ids,case_ids)
   values(p_batch_id,m.event_id,p_venue_id,auth.uid(),jsonb_build_object('venue_name',prev.venue_name,'address',prev.address,
    'latitude',prev.latitude,'longitude',prev.longitude,'city_id',prev.city_id,'country_id',prev.country_id,'city',prev.city,
    'country',prev.country,'postal_code',prev.postal_code,'timezone',prev.timezone,'event_location',prev.field_provenance->'event_location'),
    v_reviews,v_issues,v_cases);
   v_done:=v_done||to_jsonb(m.event_id);
  exception when raise_exception or integrity_constraint_violation or data_exception or serialization_failure
   or no_data_found or lock_not_available then
   v_failed:=v_failed||jsonb_build_array(jsonb_build_object('event_id',r.item->>'event_id','error',sqlerrm));
  end;
 end loop;
 return jsonb_build_object('ok',true,'batch_id',p_batch_id,'linked',v_done,'failed',v_failed,'remaining',v_remaining);
end $fn$;

-- Undo restores the stored location and reopens the findings. An event somebody changed to another
-- venue since is left alone and reported.
create or replace function public.undo_admin_review_venue_bundle(p_batch_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare v_started timestamptz:=clock_timestamp(); a api_private.review_venue_bundle_actions; e public.events; p jsonb;
 v_undone integer:=0; v_skipped jsonb:='[]'; v_remaining integer; v_seen bigint:=0;
begin
 perform api_private.assert_venue_bundle_admin();
 if not exists(select 1 from api_private.review_venue_bundle_actions where batch_id=p_batch_id) then
  raise exception 'This batch does not exist';end if;
 loop
  exit when clock_timestamp()>v_started+interval '4 seconds';
  select * into a from api_private.review_venue_bundle_actions x where x.batch_id=p_batch_id and x.undone_at is null
   and x.id>v_seen order by x.id limit 1 for update;
  exit when not found;
  v_seen:=a.id; p:=a.previous_event;
  begin
   select * into strict e from public.events where id=a.event_id for update;
   if e.venue_id is distinct from a.venue_id then raise exception 'The event location was changed since';end if;
   update public.events set venue_id=null,venue_name=p->>'venue_name',address=p->>'address',
    latitude=(p->>'latitude')::numeric,longitude=(p->>'longitude')::numeric,city_id=(p->>'city_id')::uuid,
    country_id=(p->>'country_id')::uuid,city=p->>'city',country=p->>'country',postal_code=p->>'postal_code',
    timezone=p->>'timezone',updated_at=clock_timestamp(),
    field_provenance=(coalesce(field_provenance,'{}')-'event_location')||case when jsonb_typeof(p->'event_location')='object'
     then jsonb_build_object('event_location',p->'event_location') else '{}'::jsonb end
   where id=a.event_id;
   select * into strict e from public.events where id=a.event_id;
   if e.venue_id is not null then raise exception 'The venue link could not be removed';end if;
   update public.review_queue q set status='pending',resolved_at=null,resolved_by=null,details=coalesce(details,'{}')-'event_location'
   where q.id=any(a.review_ids) and q.status<>'pending' and not exists(select 1 from public.review_queue o where o.entity_type='event'
    and o.entity_id=a.event_id and o.review_type='venue_link_candidate' and o.status='pending');
   update public.event_quality_issues i set status='open',resolved_at=null,reviewed_at=null,reviewed_by=null,resolution=null
   where i.id=any(a.issue_ids) and i.status<>'open' and not exists(select 1 from public.event_quality_issues o
    where o.event_id=a.event_id and o.issue_code=i.issue_code and o.status='open');
   if cardinality(a.issue_ids)>0 then
    update public.event_quality_current q set
     open_issue_codes=array(select distinct unnest(q.open_issue_codes||'NAMED_VENUE_UNLINKED'::text) order by 1),
     issue_codes=array(select distinct unnest(q.issue_codes||'NAMED_VENUE_UNLINKED'::text) order by 1)
    where q.event_id=a.event_id;
   end if;
   update public.admin_review_cases set active=true,updated_at=now() where id=any(a.case_ids);
   update api_private.review_venue_bundle_actions set undone_at=now() where id=a.id;
   insert into public.admin_review_decisions(queue_key,item_id,actor_id,decision,notes)
   values('venue-bundle',a.event_id,auth.uid(),'reopen','Venue bundle undone: '||p_batch_id);
   v_undone:=v_undone+1;
  exception when raise_exception or integrity_constraint_violation or data_exception or no_data_found or lock_not_available then
   v_skipped:=v_skipped||jsonb_build_array(jsonb_build_object('event_id',a.event_id,'error',sqlerrm));
  end;
 end loop;
 select count(*) into v_remaining from api_private.review_venue_bundle_actions x
 where x.batch_id=p_batch_id and x.undone_at is null and x.id>v_seen;
 return jsonb_build_object('ok',true,'undone',v_undone,'skipped',v_skipped,'remaining',v_remaining);
end $fn$;

do $grants$ declare f text;
begin
 foreach f in array array[
  'public.get_admin_review_venue_bundles(text,text,integer,integer)',
  'public.get_admin_review_venue_bundle(text,uuid,text)',
  'public.decide_admin_review_venue_bundle(uuid,text,uuid,uuid,jsonb)',
  'public.undo_admin_review_venue_bundle(uuid)'] loop
  execute format('revoke all on function %s from public,anon',f);
  execute format('grant execute on function %s to authenticated,service_role',f);
  if has_function_privilege('anon',f,'execute') then raise exception 'anon can call %',f;end if;
 end loop;
end $grants$;
