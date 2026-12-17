set lock_timeout='5s';

-- Public events can retain a publisher-confirmed street address without creating a venue.
create function api_private.publisher_confirmed_event_address(p_event uuid)
returns jsonb language sql stable set search_path='' as $fn$
 select jsonb_build_object('source_id',s.id,'payload_hash',s.payload_hash,'evidence_url',s.source_url)
 from public.events e
 join public.cities ci on ci.id=e.city_id and ci.country_id=e.country_id and ci.duplicate_of_id is null and ci.shell_status='real'
 join public.countries co on co.id=e.country_id and co.code=e.country
 join public.event_sources s on s.event_id=e.id and s.source_slug=e.data_source and s.source_entity_id=e.external_id and s.is_primary
 cross join lateral (select s.payload->'raw' raw,s.payload->'normalized' normalized) p
 where e.id=p_event and e.data_source in('outxout','display-magazin','festival-programme','queer-kalender')
  and e.location_kind='venue' and e.venue_id is null and e.landmark_id is null
  and e.is_public and e.seo_indexable and not coalesce(e.safety_gated,false)
  and e.review_status in('approved','auto') and e.status in('active','completed') and e.duplicate_of_id is null
  and length(btrim(e.venue_name))>=3 and length(btrim(e.address))>=6
  and e.address~'[[:alpha:]]' and e.address~'[[:digit:]]' and e.address!~*'\m(tba|tbd|undisclosed|secret)\M'
  and public.city_canonical_key(e.venue_name)<>public.city_canonical_key(ci.name)
  and s.payload_hash~'^[0-9a-f]{64}$' and p.normalized->>'sourceId'=e.external_id
  and p.normalized->>'sourceName'=e.data_source and p.normalized->>'title'=e.title
  and p.normalized->>'venue_name'=e.venue_name and p.normalized#>>'{location,address}'=e.address
  and public.city_canonical_key(p.normalized#>>'{location,city}')=public.city_canonical_key(ci.name)
  and coalesce(nullif(p.normalized#>>'{location,country}',''),co.code)=co.code
  and case when pg_input_is_valid(coalesce(p.normalized#>>'{dates,start}',p.normalized->>'start_date'),'timestamptz')
   then coalesce(p.normalized#>>'{dates,start}',p.normalized->>'start_date')::timestamptz=e.start_date else false end
  and not exists(select 1 from public.event_sources other where other.event_id=e.id and other.id<>s.id and other.is_primary)
  and case e.data_source
   when 'outxout' then s.source_url='https://outxout.com/'||e.external_id
    and p.raw->>'event_display_name'=e.title and p.raw->>'event_address'=e.address
    and p.raw->>'venue_name' in(e.venue_name,e.venue_name||', '||(p.normalized#>>'{location,city}'))
    and pg_input_is_valid(p.raw->>'venue_id','uuid')
    and p.normalized#>>'{location,country}'=co.code
    and case when pg_input_is_valid(p.raw->>'start_date','timestamptz') then (p.raw->>'start_date')::timestamptz=e.start_date else false end
    and not exists(select 1 from public.venue_sources vs where vs.source_slug='outxout'
     and vs.source_entity_id='venue/'||(p.normalized#>>'{metadata,source_venue_slug}'))
   when 'display-magazin' then s.source_url~'^https://www[.]display-magazin[.]ch/events/[^/?#]+/?$'
    and co.code='CH' and p.raw->>'url'=s.source_url
    and p.raw#>>'{venue,venue}'=e.venue_name and p.raw#>>'{venue,address}'=e.address
    and public.city_canonical_key(p.raw#>>'{venue,city}')=public.city_canonical_key(ci.name)
   when 'queer-kalender' then s.source_url~'^https://queer-kalender[.]nl/(en/)?page/[0-9]+/[^/?#]+/?$'
    and p.raw->>'url'=s.source_url and p.raw->>'title'=e.title and p.raw->>'venueName'=e.venue_name
    and p.raw->>'street'=e.address and p.normalized#>>'{location,country}'=co.code and co.code='NL'
    and public.city_canonical_key(p.raw->>'city')=public.city_canonical_key(ci.name)
    and case when pg_input_is_valid(p.raw->>'start','timestamptz') then (p.raw->>'start')::timestamptz=e.start_date else false end
   when 'festival-programme' then p.raw->>'method'='structured'
    and p.raw#>>'{event,url}'=s.source_url and s.source_url=e.website
    and p.raw#>>'{event,title}'=e.title and p.raw#>>'{event,venueName}'=e.venue_name
    and p.raw#>>'{event,street}'=e.address and p.raw#>>'{event,country}'=co.code
    and public.city_canonical_key(p.raw#>>'{event,city}')=public.city_canonical_key(ci.name)
    and p.normalized#>'{metadata,source_contract,errors}'='[]'::jsonb
    and case when pg_input_is_valid(p.raw#>>'{event,start}','timestamptz') then (p.raw#>>'{event,start}')::timestamptz=e.start_date else false end
    and exists(select 1 from public.events festival where festival.id=e.parent_event_id
     and festival.is_public and festival.review_status='approved' and festival.duplicate_of_id is null
     and e.website~'^https://[^/]+/.+' and festival.website~'^https://[^/]+(?:/|$)'
     and regexp_replace(public.extract_website_domain(e.website),'^www[.]','')=
         regexp_replace(public.extract_website_domain(festival.website),'^www[.]',''))
   else false end
  and api_private.jev_venue_automation_allowed(e.id)
  and not exists(select 1 from public.content_revisions h where h.source_table='events' and h.source_id=e.id
   and h.actor_kind='human' and h.changed_fields&&array['venue_name','address','city','city_id','country','country_id','start_date','data_source','external_id'])
  and not exists(select 1 from public.venues v where v.city_id=e.city_id and v.country_id=e.country_id
   and (public.dedup_despace(v.name) in(public.dedup_despace(e.venue_name),public.dedup_despace(split_part(e.venue_name,' - ',1)))
    or public.dedup_despace(split_part(v.address,',',1))=public.dedup_despace(split_part(e.address,',',1))))
  and not exists(select 1 from api_private.jev_venue_candidate_ids(e.id));
$fn$;
revoke all on function api_private.publisher_confirmed_event_address(uuid) from public,anon,authenticated;
grant execute on function api_private.publisher_confirmed_event_address(uuid) to service_role;

do $patch$
declare d text;target record;
begin
 for target in select * from (values
  ('public.event_quality_findings(uuid)'::regprocedure,
   'not api_private.event_source_confirms_ticketmaster_location(e.id,e.data_source,e.external_id,e.venue_name,e.address)',
   ' and api_private.publisher_confirmed_event_address(e.id) is null'),
  ('public.reconcile_event_venue_link_reviews()'::regprocedure,
   'OR api_private.event_source_confirms_ticketmaster_location(v_event.id,v_event.data_source,v_event.external_id,v_event.venue_name,v_event.address)',
   ' OR api_private.publisher_confirmed_event_address(v_event.id) is not null')
 ) anchors(fn,anchor,addition) loop
  d:=regexp_replace(pg_get_functiondef(target.fn),'--[^'||chr(10)||']*','','g');
  if (length(d)-length(replace(d,target.anchor,'')))/length(target.anchor)<>1 then
   raise exception 'Venue detector changed in %',target.fn;
  end if;
  execute replace(d,target.anchor,target.anchor||target.addition);
 end loop;
end $patch$;

create function api_private.reconcile_publisher_confirmed_venue_cases(p_batch integer default 12,p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare r record;proof jsonb;after_event jsonb;link_id uuid;closed integer:=0;linked integer:=0;addresses integer:=0;
 flags constant text[]:=array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker'];
begin
 perform public.assert_admin_or_internal();
 if auth.uid() is not null then raise exception 'Internal actor required';end if;
 if p_batch is null or p_batch not between 1 and 25 or p_dry_run is null then raise exception 'Invalid venue evidence batch';end if;
 if exists(select 1 from public.admin_automations where slug in('event_venue_link','review_automatic_resolution','review_publisher_confirmed_venues') and not enabled)
 then return jsonb_build_object('skipped','paused');end if;
 if not pg_try_advisory_xact_lock(hashtext('review_publisher_confirmed_venues')) then return jsonb_build_object('skipped','already_running');end if;

 for r in
  select e.id event_id,c.id case_id,e.title,e.start_date,e.venue_name,e.city_id,e.country_id,to_jsonb(e) before_event,
   c.members,s.id source_id,s.payload,s.payload_hash,s.source_url,s.source_slug
  from public.admin_review_automation_jobs j
  join public.admin_review_cases c on c.id=j.case_id and c.active and c.fingerprint=j.fingerprint
  join public.events e on e.id=case when pg_input_is_valid(c.item->>'entity_id','uuid') then (c.item->>'entity_id')::uuid end
  join public.event_sources s on s.event_id=e.id and s.source_slug=e.data_source and s.source_entity_id=e.external_id and s.is_primary
  where j.status='blocked' and j.review_block_reason='missing_action_candidate' and c.case_key='venue:'||e.id
   and c.family='venue' and c.item->>'risk'='integrity' and c.item->>'entity_table'='events'
   and not(c.item ?| flags or coalesce(c.item->'meta','{}') ?| flags or coalesce(c.item->'risk_flags','{}') ?| flags)
   and (api_private.publisher_confirmed_event_address(e.id) is not null or (e.data_source,e.venue_name) in (
    ('ticketmaster','Hamburger Mary''s - West Hollywood'),('display-magazin','Stadtkino Basel'),
    ('festival-programme','Limelight, 355 S. Monarch St, Aspen, CO, 81611, United States'),('rheinfetisch','Amadeus - Köln')))
   and e.location_kind='venue' and e.venue_id is null and e.landmark_id is null and e.is_public and e.seo_indexable
   and not coalesce(e.safety_gated,false) and e.review_status='approved' and e.status in('active','completed')
   and e.duplicate_of_id is null and s.payload_hash~'^[0-9a-f]{64}$' and s.payload#>>'{normalized,sourceId}'=e.external_id
   and s.payload#>>'{normalized,venue_name}'=e.venue_name
   and not exists(select 1 from public.event_sources other where other.event_id=e.id and other.id<>s.id and other.is_primary)
   and not exists(select 1 from public.admin_review_research_jobs x where x.case_id=c.id and x.status='running' and x.lease_expires_at>now())
  order by c.id limit greatest(50,p_batch*3) for update of e,c,j skip locked for share of s skip locked
 loop
  exit when linked+addresses>=p_batch;
  if jsonb_typeof(r.members) is distinct from 'array' then continue;end if;
  if not api_private.try_lock_review_case(r.case_id) or not api_private.jev_venue_automation_allowed(r.event_id)
    or jsonb_array_length(r.members)=0 or exists(select 1 from jsonb_array_elements(r.members) m
    where m->>'entity_id' is distinct from r.event_id::text
     or not coalesce((m->>'queue_type'='general-review' and m#>>'{meta,review_type}'='venue_link_candidate')
      or (m->>'queue_type'='event-quality' and m#>>'{meta,issue_code}'='NAMED_VENUE_UNLINKED'),false)
     or m ?| flags or coalesce(m->'meta','{}') ?| flags or coalesce(m->'risk_flags','{}') ?| flags)
  then continue;end if;
  begin
   perform 1 from public.review_queue q where q.entity_type='event' and q.entity_id=r.event_id and q.review_type='venue_link_candidate' for update nowait;
   perform 1 from public.event_quality_issues i where i.event_id=r.event_id and i.issue_code='NAMED_VENUE_UNLINKED' for update nowait;
  exception when lock_not_available then continue;end;
  if not api_private.jev_venue_automation_allowed(r.event_id) then continue;end if;

  -- Known aliases are pinned to the publisher capture and the current catalogue identity.
  select v.id,jsonb_build_object('source_id',r.source_id,'payload_hash',r.payload_hash,'evidence_url',a.url)
   into link_id,proof
  from (values
   ('ticketmaster','Hamburger Mary''s - West Hollywood','3fcf0e80-008e-4255-97cb-e24b029ec833'::uuid,'Hamburger Mary''s',
    '8288 Santa Monica Boulevard','https://www.hamburgermarys.com/weho'),
   ('display-magazin','Stadtkino Basel','507ef854-3d00-4da8-9f93-6ee1ac516bb3'::uuid,'Stadtkino',
    'Klostergasse 5','https://www.stadtkinobasel.ch/en/contact'),
   ('festival-programme','Limelight, 355 S. Monarch St, Aspen, CO, 81611, United States','00b54ce7-546a-4e22-b05a-a583d90fbeb8'::uuid,'Limelight Aspen',
    '355 S Monarch St, Aspen, CO 81611','https://www.limelighthotels.com/aspen'),
   ('rheinfetisch','Amadeus - Köln','8ce8d8e0-4163-47d4-b40a-b209a5794a9b'::uuid,'Amadeus',
    E'Pipinstraße/Vor St. Martin 8-10 \nCologne 50667','https://www.rheinfetisch.de/veranstaltungen')
  ) a(source,label,venue_id,venue_name,address,url)
  join public.venues v on v.id=a.venue_id and v.name=a.venue_name and v.address=a.address
  where a.source=r.source_slug and a.label=r.venue_name and v.city_id=r.city_id and v.country_id=r.country_id
   and v.duplicate_of_id is null and v.closed_at is null and coalesce(v.closure_status,'open')='open'
   and v.review_status='approved' and v.seo_indexable and not coalesce(v.safety_gated,false)
   and not(coalesce(r.before_event#>'{field_provenance,country_id}','{}') ?| array_remove(flags,'human_reviewed'))
   and lower(coalesce(r.before_event#>>'{field_provenance,country_id,human_reviewed}','false'))<>'true'
   and lower(coalesce(r.before_event#>>'{field_provenance,country_id,source}','')) not in('human','manual','admin','user','editorial')
   and coalesce(r.payload#>>'{normalized,title}',r.payload#>>'{raw,name}')=r.title
   and case when pg_input_is_valid(r.payload#>>'{normalized,dates,start}','timestamptz')
    then (r.payload#>>'{normalized,dates,start}')::timestamptz=r.start_date else false end
   and case a.source
    when 'ticketmaster' then r.payload#>>'{raw,id}'=r.before_event->>'external_id'
     and r.payload#>>'{raw,_embedded,venues,0,name}'=a.label and r.payload#>>'{raw,_embedded,venues,0,address,line1}'=a.address
     and r.before_event->>'address'=a.address and r.payload#>>'{raw,_embedded,venues,0,country,countryCode}'='US'
     and case when pg_input_is_valid(r.payload#>>'{raw,dates,start,dateTime}','timestamptz')
      then (r.payload#>>'{raw,dates,start,dateTime}')::timestamptz=r.start_date else false end
     and case when jsonb_typeof(r.payload#>'{raw,_embedded,venues}')='array' then jsonb_array_length(r.payload#>'{raw,_embedded,venues}')=1 else false end
    when 'display-magazin' then r.source_url~'^https://www[.]display-magazin[.]ch/events/[^/?#]+/?$'
     and r.payload#>>'{raw,venue,venue}'=a.label and r.payload#>>'{raw,venue,city}'='Basel'
     and r.before_event->>'website'~'^https://www[.]stadtkinobasel[.]ch(/|$)'
    when 'festival-programme' then r.source_url~'^https://gayskiweek[.]com/event/[^/?#]+/?$'
     and r.payload#>>'{raw,event,url}'=r.source_url and r.payload#>>'{raw,event,venueName}'=a.label
     and r.before_event->>'address'='355 S. Monarch St'
    when 'rheinfetisch' then r.source_url='https://www.rheinfetisch.de/kalender' and r.title='Rheinfetisch Social'
     and r.payload#>>'{normalized,location,address}'='Vor St. Martin 8' and r.before_event->>'address'='Vor St. Martin 8'
     and r.payload#>>'{normalized,location,postal_code}'='50667' and r.payload#>>'{normalized,location,country}'='DE'
     and r.start_date in(timestamptz '2027-01-13 19:00 Europe/Berlin',timestamptz '2027-02-17 19:00 Europe/Berlin',
      timestamptz '2027-03-10 19:00 Europe/Berlin')
    else false end
   and not exists(select 1 from public.content_revisions h where h.source_table='events' and h.source_id=r.event_id
    and h.actor_kind='human' and h.changed_fields&&array['venue_id','venue_name','address','city_id','country_id','start_date'])
   and not exists(select 1 from public.events peer where peer.id<>r.event_id and peer.duplicate_of_id is null
    and peer.venue_id=v.id and peer.start_date=r.start_date and lower(btrim(peer.title))=lower(btrim(r.title)))
  for share of v skip locked;

  if link_id is null then proof:=api_private.publisher_confirmed_event_address(r.event_id);end if;
  if proof is null then continue;end if;
  if link_id is null then addresses:=addresses+1;else linked:=linked+1;end if;
  if p_dry_run then continue;end if;

  if link_id is not null then
   perform set_config('app.actor','system:publisher-confirmed-venue:v1',true);
   update public.events e set venue_id=link_id,updated_at=now(),field_provenance=coalesce(e.field_provenance,'{}')||
    jsonb_build_object('venue_id',proof||jsonb_build_object('source','publisher_confirmed_venue:v1','source_ref',link_id,'at',now(),'human_reviewed',false))
   where e.id=r.event_id returning to_jsonb(e) into after_event;
   if after_event->>'venue_id' is distinct from link_id::text or
    after_event-array['venue_id','updated_at','field_provenance','geo_linked_at'] is distinct from
     r.before_event-array['venue_id','updated_at','field_provenance','geo_linked_at']
    or (after_event->'geo_linked_at' is distinct from r.before_event->'geo_linked_at'
     and (after_event->>'geo_linked_at')::timestamptz is distinct from now())
    or (after_event->'field_provenance')-array['venue_id','country_id'] is distinct from
     coalesce(nullif(r.before_event->'field_provenance','null'::jsonb),'{}')-array['venue_id','country_id']
    or after_event#>'{field_provenance,country_id}' is distinct from jsonb_build_object(
     'source','venue','source_ref',link_id,'imported_at',now(),'method','foreign_key_derivation')
   then raise exception 'Venue link changed unrelated event fields';end if;
   insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('event',r.event_id,'publisher_confirmed_venue:v1',r.before_event,after_event);
  end if;

  with pending as materialized(
   select q.id,to_jsonb(q) previous_value from public.review_queue q where q.entity_type='event' and q.entity_id=r.event_id
    and q.review_type='venue_link_candidate' and q.status='pending' and q.resolved_by is null and q.resolved_at is null
  ), changed as (
   update public.review_queue q set status='resolved',resolved_at=now(),details=coalesce(q.details,'{}')||proof||
    jsonb_build_object('resolution',case when link_id is null then 'publisher_confirmed_event_address' else 'publisher_confirmed_venue' end,
     'resolved_automatically',true,'human_reviewed',false)
   from pending p where q.id=p.id returning q.id,to_jsonb(q) next_value
  ) insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    select 'review_queue',ch.id,'publisher_confirmed_event_location:v1',p.previous_value,ch.next_value from changed ch join pending p using(id);

  with pending as materialized(
   select i.id,to_jsonb(i) previous_value from public.event_quality_issues i where i.event_id=r.event_id
    and i.issue_code='NAMED_VENUE_UNLINKED' and i.detector='event-quality-scan' and i.status='open'
    and i.reviewed_by is null and i.reviewed_at is null and i.resolved_at is null and i.resolution is null
  ), changed as (
   update public.event_quality_issues i set status='resolved',resolved_at=now(),resolution='Publisher confirmed event location '||proof::text
   from pending p where i.id=p.id returning i.id,to_jsonb(i) next_value
  ) insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    select 'event_quality_issue',ch.id,'publisher_confirmed_event_location:v1',p.previous_value,ch.next_value from changed ch join pending p using(id);

  if not exists(select 1 from public.event_quality_issues i where i.event_id=r.event_id and i.issue_code='NAMED_VENUE_UNLINKED' and i.status='open') then
   update public.event_quality_current set issue_codes=array_remove(issue_codes,'NAMED_VENUE_UNLINKED'),
    open_issue_codes=array_remove(open_issue_codes,'NAMED_VENUE_UNLINKED') where event_id=r.event_id;
  end if;
  closed:=closed+api_private.reconcile_completed_venue_review_cases(array[r.event_id]);
 end loop;
 return jsonb_build_object('dry_run',p_dry_run,'confirmed_links',linked,'confirmed_addresses',addresses,'cases_closed',closed);
end $fn$;

revoke all on function api_private.reconcile_publisher_confirmed_venue_cases(integer,boolean) from public,anon,authenticated;
grant execute on function api_private.reconcile_publisher_confirmed_venue_cases(integer,boolean) to service_role;

insert into public.admin_automations(slug,name,description,managed_by,enabled,trigger,schedule,action,lifecycle_state)
values('review_publisher_confirmed_venues','Resolve publisher-confirmed event locations',
 'Links verified aliases or resolves findings for confirmed street addresses without a matching venue.', 'system',true,'{"type":"schedule"}',
 '3-59/10 * * * *','{"type":"cron","jobname":"review_publisher_confirmed_venues","fn":"api_private.reconcile_publisher_confirmed_venue_cases","command":"set statement_timeout=''40s''; select api_private.reconcile_publisher_confirmed_venue_cases(12,false);"}', 'active');
select cron.schedule(slug,schedule,public.admin_automation_effective_command(slug,action->>'command'))
 from public.admin_automations where slug='review_publisher_confirmed_venues';
reset lock_timeout;
