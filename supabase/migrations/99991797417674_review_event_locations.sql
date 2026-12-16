-- An event can meet at a venue, a landmark, or an outdoor point. Matching and
-- optional creation resolve the existing review in the same transaction.
begin;
set local lock_timeout='30s';

alter table public.events
 add column landmark_id uuid references public.geo_landmark_profiles(place_id),
 add column location_kind text not null default 'venue',
 add constraint events_location_kind_check check(location_kind in ('venue','landmark','outdoor')),
 add constraint events_location_target_check check(
  (venue_id is null or location_kind='venue') and
  (landmark_id is null or location_kind='landmark') and
  (location_kind<>'landmark' or landmark_id is not null));
create index events_landmark_id_idx on public.events(landmark_id) where landmark_id is not null;

-- Validate draft location values without writing, so searching another city
-- never needs a preparatory Save button.
create function api_private.review_event_location_draft(p_event public.events,p_fields jsonb)
returns public.events language plpgsql stable set search_path='' as $fn$
declare e public.events:=p_event; city public.cities; country public.countries;
begin
 if jsonb_typeof(p_fields) is distinct from 'object' or exists(
  select 1 from jsonb_object_keys(p_fields) k where k not in
   ('venue_name','address','city','country','city_id','country_id','postal_code','timezone','latitude','longitude')) then
  raise exception 'Only event location fields may be corrected';end if;
 p_fields:=p_fields||(select coalesce(jsonb_object_agg(key,'null'::jsonb),'{}') from jsonb_each(p_fields)
  where key in ('city_id','country_id','latitude','longitude') and value='""'::jsonb);
 e:=jsonb_populate_record(e,p_fields);
 if e.city_id is not null then
  select * into city from public.cities where id=e.city_id and duplicate_of_id is null;
  if not found or (e.country_id is not null and e.country_id is distinct from city.country_id) then
   raise exception 'Choose a city in the selected country';end if;
  e.city:=city.name;e.country_id:=city.country_id;
  if nullif(e.timezone,'') is null or e.city_id is distinct from p_event.city_id then e.timezone:=city.timezone;end if;
 end if;
 if e.country_id is not null then
  select * into country from public.countries where id=e.country_id;
  if not found then raise exception 'Choose a current country';end if;
  e.country:=country.code;
 end if;
 if (e.latitude is null)<>(e.longitude is null) or e.latitude not between -90 and 90 or e.longitude not between -180 and 180
  or (e.latitude=0 and e.longitude=0) then raise exception 'Choose a valid map point';end if;
 if nullif(e.timezone,'') is not null and not exists(select 1 from pg_catalog.pg_timezone_names where name=e.timezone) then
  raise exception 'Choose a valid timezone';end if;
 return e;
end $fn$;
revoke all on function api_private.review_event_location_draft(public.events,jsonb) from public,anon,authenticated;

create function api_private.get_event_location_review_context(p_event_id uuid,p_search text default null,p_location jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare e public.events; context jsonb; candidates jsonb; event_street text; location_error text;
begin
 if auth.uid() is null or not public.has_role_jwt('admin'::public.app_role) then
  raise exception 'Admin account required' using errcode='42501';end if;
 select * into strict e from public.events where id=p_event_id;
 context:=jsonb_build_object('event',jsonb_build_object('id',e.id,'updated_at',e.updated_at,'venue_id',e.venue_id,
  'source_url',coalesce(e.website,e.ticket_url)),'publisher_location',(
   select jsonb_build_object('venue_name',nullif(btrim(s.payload#>>'{normalized,venue_name}'),''),
    'address',nullif(btrim(s.payload#>>'{normalized,location,address}'),''),
    'source_url',coalesce(s.source_url,case when s.source_slug='ticketmaster' and s.payload#>>'{raw,id}'=s.source_entity_id
     and s.payload#>>'{raw,url}'~'^https://(www[.])?(ticketmaster[.]com|ticketweb[.]com)/' then s.payload#>>'{raw,url}' end))
   from public.event_sources s where s.event_id=e.id and s.source_slug=e.data_source and s.source_entity_id=e.external_id
    and s.payload_hash~'^[0-9a-f]{64}$' and (nullif(btrim(s.payload#>>'{normalized,venue_name}'),'') is not null
     or nullif(btrim(s.payload#>>'{normalized,location,address}'),'') is not null)));
 begin
  e:=api_private.review_event_location_draft(e,p_location);
 exception when raise_exception or data_exception then location_error:=sqlerrm;
 end;
 if e.address ~ '^[[:space:]]*[0-9]+[[:alnum:]-]*[[:space:]]+[[:alpha:]]' then
  event_street:=btrim(regexp_replace(public.city_canonical_key(e.address),'[^[:alnum:]]+',' ','g'));end if;
 with locations as (
  select v.id,'venue'::text kind,v.name,v.address,v.website,v.latitude,v.longitude,false draft
  from public.venues v where v.city_id=e.city_id and v.country_id=e.country_id
   and v.duplicate_of_id is null and v.closed_at is null and coalesce(v.review_status,'')<>'archived'
  union all
  select p.id,'landmark',p.name,l.address,l.website,p.latitude,p.longitude,l.needs_review
  from public.geo_places p join public.geo_landmark_profiles l on l.place_id=p.id
  where p.place_type='landmark' and p.city_id=e.city_id and p.country_id=e.country_id
   and p.duplicate_of_id is null and l.closure_status='open'
 ), matches as (
  select x.*,public.normalize_name(x.name)=public.normalize_name(e.venue_name) name_exact,
   coalesce(event_street is not null and x.address ~ '^[[:space:]]*[0-9]+[[:alnum:]-]*[[:space:]]+[[:alpha:]]'
    and (starts_with(address_key.key||' ',event_street||' ') or starts_with(event_street||' ',address_key.key||' ')),false) street_address_overlap,
   extensions.similarity(public.normalize_name(x.name),public.normalize_name(e.venue_name)) similarity,
   case when e.latitude is not null and x.latitude is not null and x.longitude is not null then
    round((2*6371000*asin(least(1.0::float8,sqrt(
     power(sin(radians((x.latitude-e.latitude)::float8)/2),2)+cos(radians(e.latitude::float8))*cos(radians(x.latitude::float8))*
     power(sin(radians((x.longitude-e.longitude)::float8)/2),2)))))::numeric,1) end distance_m
  from locations x cross join lateral (
   select btrim(regexp_replace(public.city_canonical_key(x.address),'[^[:alnum:]]+',' ','g')) key) address_key
  where location_error is null
 ), ranked as (
  select * from matches where case when nullif(btrim(p_search),'') is not null then
   position(lower(btrim(p_search)) in lower(name))>0 else
   name_exact or street_address_overlap or similarity>=0.35 or distance_m<=500 end
  order by name_exact desc nulls last,street_address_overlap desc,similarity desc nulls last,distance_m nulls last,kind,id limit 30
 ) select coalesce(jsonb_agg(to_jsonb(r)),'[]') into candidates from ranked r;
 return context||jsonb_build_object('event',(context->'event')||jsonb_build_object(
  'venue_name',e.venue_name,'address',e.address,'city_id',e.city_id,'country_id',e.country_id,
  'postal_code',e.postal_code,'timezone',e.timezone,'latitude',e.latitude,'longitude',e.longitude,
  'landmark_id',e.landmark_id,'location_kind',e.location_kind),
  'city',e.city,'country',coalesce((select name from public.countries where id=e.country_id),e.country),
  'location_error',location_error,'candidates',candidates);
end $fn$;
revoke all on function api_private.get_event_location_review_context(uuid,text,jsonb) from public,anon,authenticated;
create function public.get_event_location_review_context(p_event_id uuid,p_search text default null,p_location jsonb default '{}')
returns jsonb language sql stable security definer set search_path=''
as $fn$select api_private.get_event_location_review_context(p_event_id,p_search,p_location)$fn$;
revoke all on function public.get_event_location_review_context(uuid,text,jsonb) from public,anon;
grant execute on function public.get_event_location_review_context(uuid,text,jsonb) to authenticated;

create function api_private.admin_review_match_event_location(
 p_queue_type text,p_item_id uuid,p_expected_updated_at timestamptz,p_kind text,
 p_location_id uuid default null,p_fields jsonb default '{}',p_new_location jsonb default null,
 p_case_id uuid default null,p_fingerprint text default null,p_member_ids uuid[] default null)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare c public.admin_review_cases; e public.events; previous public.events; v public.venues;
 place public.geo_places; landmark public.geo_landmark_profiles; m jsonb; live jsonb; org jsonb;
 event_id uuid; target_id uuid:=p_location_id; location_name text; location_address text;
 location_lat numeric; location_lon numeric; audit jsonb; created boolean:=false;
begin
 if auth.uid() is null or not public.has_role_jwt('admin'::public.app_role) then
  raise exception 'Admin account required' using errcode='42501';end if;
 if p_kind is null or p_kind not in ('venue','landmark','outdoor') then raise exception 'Choose a venue, landmark or outdoor meeting point';end if;
 if p_case_id is not null then
  select * into c from public.admin_review_cases where id=p_case_id and active for update;
  if not found or c.family<>'venue' or not public.review_case_can_read(c.required_role)
   or not public.review_case_sources_authorized(c.members) then raise exception 'Case is unavailable' using errcode='42501';end if;
  if c.fingerprint is distinct from p_fingerprint then raise exception 'Case evidence changed. Reload before deciding.' using errcode='40001';end if;
  if p_queue_type<>'review-case' or p_item_id<>c.id then raise exception 'Review does not match this case';end if;
  if jsonb_array_length(c.members)=0 or (p_member_ids is not null and
   (select array_agg(id order by id) from unnest(p_member_ids) id) is distinct from
   (select array_agg((value->>'id')::uuid order by (value->>'id')::uuid) from jsonb_array_elements(c.members))) then
   raise exception 'Choose all current findings for this event';end if;
  event_id:=(c.item->>'entity_id')::uuid;
  for m in select value from jsonb_array_elements(c.members) loop
   if m->>'entity_id' is distinct from event_id::text or not (
    m->>'queue_type'='event-quality' and m#>>'{meta,issue_code}'='NAMED_VENUE_UNLINKED' or
    m->>'queue_type'='general-review' and m#>>'{meta,review_type}'='venue_link_candidate') then raise exception 'Case contains another kind of finding';end if;
   live:=public.admin_review_item(m->>'queue_type',(m->>'id')::uuid);
   if live is null or (live->'meta')#-'{details,observed_at}' is distinct from (m->'meta')#-'{details,observed_at}' then
    raise exception 'A source finding changed. Reload the case.' using errcode='40001';end if;
  end loop;
 elsif p_queue_type='general-review' then
  select entity_id into event_id from public.review_queue where id=p_item_id and entity_type='event' and review_type='venue_link_candidate' and status='pending';
 elsif p_queue_type='event-quality' then
  select q.event_id into event_id from public.event_quality_issues q where id=p_item_id and issue_code='NAMED_VENUE_UNLINKED' and status='open';
 else raise exception 'Unsupported event location review';end if;
 if event_id is null then raise exception 'Review is no longer pending' using errcode='40001';end if;
 select * into strict previous from public.events where id=event_id for update;
 if previous.updated_at is distinct from p_expected_updated_at then raise exception 'Event changed since comparison. Reload before deciding.' using errcode='40001';end if;
 if previous.venue_id is not null or previous.landmark_id is not null or previous.location_kind='outdoor' or previous.duplicate_of_id is not null then
  raise exception 'Event already matched or merged. Refresh the queue.';end if;
 if p_case_id is null then
  if p_queue_type='general-review' then perform 1 from public.review_queue where id=p_item_id and status='pending' for update;
  else perform 1 from public.event_quality_issues where id=p_item_id and status='open' for update;end if;
  if not found then raise exception 'Review is no longer pending' using errcode='40001';end if;
 end if;
 e:=api_private.review_event_location_draft(previous,p_fields);
 if e.city_id is null or e.country_id is null then raise exception 'Choose the event city and country';end if;
 if p_new_location is not null then
  if target_id is not null or p_kind='outdoor' or jsonb_typeof(p_new_location) is distinct from 'object'
   or exists(select 1 from jsonb_object_keys(p_new_location) k where k not in ('name','category','landmark_kind','website')) then
   raise exception 'Invalid new location';end if;
  location_name:=nullif(btrim(p_new_location->>'name'),'');
  if location_name is null or length(location_name)>255 or e.latitude is null or e.longitude is null then
   raise exception 'New locations need a name and map point';end if;
  if nullif(p_new_location->>'website','') is not null and p_new_location->>'website' !~ '^https?://' then
   raise exception 'Enter a valid website';end if;
  -- Serialize duplicate creation even when two admins review different events.
  perform pg_advisory_xact_lock(hashtextextended(p_kind||':'||e.city_id::text||':'||public.normalize_name(location_name),0));
  if p_kind='venue' then
   if nullif(btrim(e.address),'') is null then raise exception 'A venue needs a street address';end if;
   if exists(select 1 from public.venues where city_id=e.city_id and duplicate_of_id is null
    and public.normalize_name(name)=public.normalize_name(location_name) and public.city_canonical_key(address)=public.city_canonical_key(e.address)) then
    raise exception 'A matching venue already exists. Select it from the results.';end if;
   org:=public.cms_organisation_save(null,jsonb_build_object('name',location_name,'roles',jsonb_build_array('venue'),'status','draft'),
    jsonb_build_array(jsonb_build_object('name',location_name,'address',e.address,'city',e.city,'country',e.country,
     'city_id',e.city_id,'country_id',e.country_id,'latitude',e.latitude,'longitude',e.longitude,'postal_code',e.postal_code,
     'timezone',e.timezone,'category',coalesce(nullif(p_new_location->>'category',''),'event-venue'),
     'website',nullif(p_new_location->>'website',''),'review_status','pending','seo_indexable',false)),null);
   select id into strict target_id from public.venues where organization_id=(org->>'id')::uuid and duplicate_of_id is null;
  else
   if exists(select 1 from public.geo_places where place_type='landmark' and city_id=e.city_id and duplicate_of_id is null
    and public.normalize_name(name)=public.normalize_name(location_name)) then raise exception 'A matching landmark already exists. Review its catalogue record.';end if;
   target_id:=gen_random_uuid();
   insert into public.geo_places(id,place_type,parent_id,name,slug,latitude,longitude,data_source,seo_indexable)
   values(target_id,'landmark',e.city_id,location_name,coalesce(nullif(public.generate_slug(location_name),''),'landmark')||'-'||substr(target_id::text,1,8),e.latitude,e.longitude,'admin_event_location_review',false);
   insert into public.geo_landmark_profiles(place_id,landmark_kind,address,website,needs_review,created_by,updated_by)
   values(target_id,coalesce(nullif(p_new_location->>'landmark_kind',''),'landmark'),e.address,nullif(p_new_location->>'website',''),true,auth.uid(),auth.uid());
  end if;
  created:=true;
 end if;
 if p_kind='venue' then
  select * into v from public.venues where id=target_id and duplicate_of_id is null and closed_at is null and coalesce(review_status,'')<>'archived' for share;
  if not found or v.city_id is distinct from e.city_id or v.country_id is distinct from e.country_id then raise exception 'Choose an open canonical venue in the event city and country';end if;
  if exists(select 1 from public.events other where other.id<>e.id and other.venue_id=v.id and lower(btrim(other.title))=lower(btrim(e.title))
   and other.start_date=e.start_date and other.status<>'archived' and other.duplicate_of_id is null) then raise exception 'This location would conflict with another event occurrence. Review duplicates first';end if;
  location_name:=v.name;location_address:=v.address;location_lat:=v.latitude;location_lon:=v.longitude;
 elsif p_kind='landmark' then
  select * into place from public.geo_places where id=target_id and place_type='landmark' and duplicate_of_id is null for share;
  if not found or place.city_id is distinct from e.city_id or place.country_id is distinct from e.country_id then raise exception 'Choose a landmark in the event city and country';end if;
  select * into landmark from public.geo_landmark_profiles where place_id=target_id and closure_status='open' for share;
  if not found then raise exception 'Landmark is closed';end if;
  if exists(select 1 from public.events other where other.id<>e.id and other.landmark_id=target_id and lower(btrim(other.title))=lower(btrim(e.title))
   and other.start_date=e.start_date and other.status<>'archived' and other.duplicate_of_id is null) then raise exception 'This location would conflict with another event occurrence. Review duplicates first';end if;
  location_name:=place.name;location_address:=landmark.address;location_lat:=place.latitude;location_lon:=place.longitude;
 else
  if target_id is not null or nullif(btrim(e.venue_name),'') is null or e.latitude is null or e.longitude is null then
   raise exception 'An outdoor meeting point needs a name and map point';end if;
  location_name:=btrim(e.venue_name);location_address:=e.address;location_lat:=e.latitude;location_lon:=e.longitude;
 end if;
 audit:=jsonb_build_object('kind',p_kind,'location_id',target_id,'source','admin_event_location_review',
  'human_reviewed',true,'actor_id',auth.uid(),'at',now(),'created',created);
 update public.events set location_kind=p_kind,venue_id=case when p_kind='venue' then target_id end,
  landmark_id=case when p_kind='landmark' then target_id end,venue_name=coalesce(nullif(btrim(e.venue_name),''),location_name),
  address=coalesce(nullif(e.address,''),location_address),
  latitude=case when p_fields?'latitude' then e.latitude else coalesce(location_lat,e.latitude) end,
  longitude=case when p_fields?'longitude' then e.longitude else coalesce(location_lon,e.longitude) end,
  city_id=e.city_id,country_id=e.country_id,city=e.city,country=e.country,postal_code=e.postal_code,timezone=e.timezone,
  updated_at=clock_timestamp(),field_provenance=coalesce(previous.field_provenance,'{}')||jsonb_build_object('event_location',audit)
 where id=e.id;
 update public.review_queue set status='resolved',resolved_by=auth.uid(),resolved_at=now(),
  details=coalesce(details,'{}')||jsonb_build_object('event_location',audit)
 where entity_type='event' and entity_id=e.id and review_type='venue_link_candidate' and status='pending';
 update public.event_quality_issues q set status='resolved',resolved_at=now(),reviewed_at=now(),reviewed_by=auth.uid(),
  resolution='Matched event location: '||p_kind where q.event_id=e.id and q.issue_code='NAMED_VENUE_UNLINKED' and q.status='open';
 update public.event_quality_current q set open_issue_codes=array_remove(q.open_issue_codes,'NAMED_VENUE_UNLINKED'),
  issue_codes=array_remove(q.issue_codes,'NAMED_VENUE_UNLINKED') where q.event_id=e.id;
 if p_case_id is not null then update public.admin_review_cases set active=false,updated_at=now() where id=c.id;end if;
 insert into public.admin_review_decisions(queue_key,item_id,actor_id,decision,notes)
 values(p_queue_type,p_item_id,auth.uid(),'approve','Matched '||p_kind||': '||location_name);
 return jsonb_build_object('ok',true,'event_id',e.id,'kind',p_kind,'location_id',target_id,'created',created);
end $fn$;
revoke all on function api_private.admin_review_match_event_location(text,uuid,timestamptz,text,uuid,jsonb,jsonb,uuid,text,uuid[]) from public,anon,authenticated;
create function public.admin_review_match_event_location(
 p_queue_type text,p_item_id uuid,p_expected_updated_at timestamptz,p_kind text,
 p_location_id uuid default null,p_fields jsonb default '{}',p_new_location jsonb default null,
 p_case_id uuid default null,p_fingerprint text default null,p_member_ids uuid[] default null)
returns jsonb language sql security definer set search_path=''
as $fn$select api_private.admin_review_match_event_location(p_queue_type,p_item_id,p_expected_updated_at,p_kind,
 p_location_id,p_fields,p_new_location,p_case_id,p_fingerprint,p_member_ids)$fn$;
revoke all on function public.admin_review_match_event_location(text,uuid,timestamptz,text,uuid,jsonb,jsonb,uuid,text,uuid[]) from public,anon;
grant execute on function public.admin_review_match_event_location(text,uuid,timestamptz,text,uuid,jsonb,jsonb,uuid,text,uuid[]) to authenticated;

-- Outdoor points and landmarks must not be requeued or overwritten by venue
-- matching. Keep the rest of the existing detector and candidate policy intact.
do $patch$
declare definition text; needle text;
begin
 definition:=pg_get_functiondef('public.find_event_venue_candidates(integer,boolean)'::regprocedure);
 needle:='WHERE e.venue_id IS NULL AND nullif';
 if (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 then raise exception 'Venue candidate eligibility changed';end if;
 execute replace(definition,needle,'WHERE e.location_kind=''venue'' AND e.venue_id IS NULL AND nullif');
 definition:=pg_get_functiondef('public.event_quality_findings(uuid)'::regprocedure);
 needle:='from e where nullif(btrim(venue_name),'''') is not null and venue_id is null';
 if (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 then raise exception 'Event location detector changed';end if;
 execute replace(definition,needle,needle||' and e.location_kind=''venue''');
 definition:=pg_get_functiondef('api_private.link_event_venues(integer,boolean,boolean)'::regprocedure);
 needle:='WHERE e.id = a.event_id AND e.venue_id IS NULL';
 if (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 then raise exception 'Venue linker update changed';end if;
 execute replace(definition,needle,needle||' AND e.location_kind=''venue''');
end $patch$;
notify pgrst,'reload schema';


commit;
