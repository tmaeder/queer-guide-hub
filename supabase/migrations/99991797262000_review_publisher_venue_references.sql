-- Publisher IDs establish identity even when display names append a city.
set local lock_timeout='5s';

create function api_private.reconcile_outxout_event_venues(p_batch integer default 50,p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare r record; finding record; before_reviews jsonb; before_issues jsonb; after_row jsonb;
 n integer:=0; review_count integer:=0; issue_count integer:=0; selected_ids uuid[]:='{}';
begin
 perform public.assert_admin_or_internal();
 if auth.uid() is not null then raise exception 'Internal actor required';end if;
 if exists(select 1 from public.admin_automations where slug in('review_automatic_resolution','event_venue_link') and not enabled)
 then return jsonb_build_object('skipped','paused');end if;
 if not pg_try_advisory_xact_lock(hashtext('review_automatic_resolution'))
 then return jsonb_build_object('skipped','already_running');end if;
 for r in
  select e.id,v.id venue_id,es.id event_source_id,vs.id venue_source_id,
   es.payload_hash event_payload_hash,vs.payload_hash venue_payload_hash,
   to_jsonb(e) old_event,es.payload#>>'{raw,venue_id}' publisher_venue_id
  from public.events e
  join public.event_sources es on es.event_id=e.id and es.source_slug='outxout' and es.source_entity_id=e.external_id
  join public.venue_sources vs on vs.source_slug='outxout'
   and vs.source_entity_id='venue/'||(es.payload#>>'{normalized,metadata,source_venue_slug}')
  join public.venues v on v.id=vs.venue_id and v.duplicate_of_id is null and v.closed_at is null
  join public.cities ci on ci.id=e.city_id and ci.country_id=e.country_id and ci.duplicate_of_id is null
  join public.countries co on co.id=e.country_id
  where e.data_source='outxout' and e.venue_id is null and e.duplicate_of_id is null
   and e.is_public and not coalesce(e.safety_gated,false) and coalesce(e.status,'active') not in('archived','cancelled','rejected')
   and v.city_id=e.city_id and v.country_id=e.country_id
   and e.external_id=es.payload#>>'{normalized,sourceId}'
   and es.source_url='https://outxout.com/'||e.external_id
   and vs.source_url='https://outxout.com/'||vs.source_entity_id
   and es.payload#>>'{raw,venue_id}' ~ '^[0-9a-f-]{36}$'
   and es.payload#>>'{raw,venue_id}'=vs.payload#>>'{normalized,metadata,source_native_id}'
   and es.payload#>>'{raw,venue_slug}'=es.payload#>>'{normalized,metadata,source_venue_slug}'
   and es.payload#>>'{normalized,title}'=e.title
   and es.payload#>>'{raw,event_display_name}'=e.title
   and es.payload#>>'{normalized,venue_name}'=e.venue_name
   and es.payload#>>'{raw,venue_name}'=e.venue_name
   and es.payload#>>'{normalized,location,country}'=co.code
   and vs.payload#>>'{normalized,location,country}'=co.code
   and public.city_canonical_key(es.payload#>>'{normalized,location,city}')=public.city_canonical_key(ci.name)
   and public.city_canonical_key(vs.payload#>>'{normalized,location,city}')=public.city_canonical_key(ci.name)
   and es.payload_hash ~ '^[a-f0-9]{64}$' and vs.payload_hash ~ '^[a-f0-9]{64}$'
   and case when pg_input_is_valid(es.payload#>>'{normalized,start_date}','timestamptz')
     and pg_input_is_valid(es.payload#>>'{raw,start_date}','timestamptz')
    then (es.payload#>>'{normalized,start_date}')::timestamptz=e.start_date
     and (es.payload#>>'{raw,start_date}')::timestamptz=e.start_date else false end
   and length(btrim(e.address))>=6 and e.address ~ '[0-9]'
   and es.payload#>>'{raw,event_address}'=e.address
   and es.payload#>>'{normalized,location,address}'=e.address
   and vs.payload#>>'{normalized,location,address}'=e.address
   and length(btrim(v.address))>=6 and v.address ~ '[0-9]'
   and position(' '||btrim(regexp_replace(lower(v.address),'[^[:alnum:]]+',' ','g'))||' ' in
    ' '||btrim(regexp_replace(lower(e.address),'[^[:alnum:]]+',' ','g'))||' ')>0
   and (e.latitude is null and e.longitude is null or
    public.haversine_m(e.latitude::numeric,e.longitude::numeric,v.latitude::numeric,v.longitude::numeric)<=100)
   and not(coalesce(e.field_provenance,'{}') ?| array['venue_id','venue_name'])
   and not exists(select 1 from public.content_revisions cr where cr.source_table='events' and cr.source_id=e.id
    and cr.actor_kind='human' and cr.changed_fields && array['venue_id','venue_name','city_id','country_id','external_id','data_source'])
   and not exists(select 1 from public.venue_sources peer where peer.source_slug=vs.source_slug
    and peer.source_entity_id=vs.source_entity_id and peer.id<>vs.id)
   and not exists(select 1 from public.event_sources peer where peer.source_slug=es.source_slug
    and peer.source_entity_id=es.source_entity_id and peer.id<>es.id)
   and not exists(select 1 from public.events peer where peer.id<>e.id and peer.duplicate_of_id is null
    and peer.venue_id=v.id and peer.start_date=e.start_date and lower(btrim(peer.title))=lower(btrim(e.title)))
   and not exists(select 1 from public.review_queue q where q.entity_type='event' and q.entity_id=e.id
    and q.review_type='venue_link_candidate' and (q.resolved_by is not null or q.status='pending' and
     (coalesce(q.details,'{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed']
      or q.details->>'hard_blocker'='true')))
   and not exists(select 1 from public.event_quality_issues i where i.event_id=e.id and i.issue_code='NAMED_VENUE_UNLINKED'
    and (i.reviewed_by is not null or i.status='open' and (i.reviewed_at is not null or i.resolution is not null
     or coalesce(i.evidence,'{}') ?| array['manual_hold','manual_review_required','governance_resolution','requires_confirm','force_review','human_reviewed']
     or i.evidence->>'hard_blocker'='true')))
  order by e.id limit greatest(0,least(coalesce(p_batch,0),100))
  for update of e skip locked for share of v,es,vs skip locked
 loop
  begin
   perform 1 from public.review_queue where entity_type='event' and entity_id=r.id and review_type='venue_link_candidate' for update nowait;
   perform 1 from public.event_quality_issues where event_id=r.id and issue_code='NAMED_VENUE_UNLINKED' for update nowait;
  exception when lock_not_available then continue;end;
  if exists(select 1 from public.review_queue q where q.entity_type='event' and q.entity_id=r.id
   and q.review_type='venue_link_candidate' and (q.resolved_by is not null or q.status='pending' and
    (coalesce(q.details,'{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed']
     or q.details->>'hard_blocker'='true')))
   or exists(select 1 from public.event_quality_issues i where i.event_id=r.id and i.issue_code='NAMED_VENUE_UNLINKED'
    and (i.reviewed_by is not null or i.status='open' and (i.reviewed_at is not null or i.resolution is not null
     or coalesce(i.evidence,'{}') ?| array['manual_hold','manual_review_required','governance_resolution','requires_confirm','force_review','human_reviewed']
     or i.evidence->>'hard_blocker'='true')))
  then continue;end if;
  n:=n+1;selected_ids:=array_append(selected_ids,r.id);
  if p_dry_run is distinct from false then continue;end if;
  select coalesce(jsonb_agg(to_jsonb(q)),'[]') into before_reviews from public.review_queue q
   where q.entity_type='event' and q.entity_id=r.id and q.review_type='venue_link_candidate' and q.status='pending';
  select coalesce(jsonb_agg(to_jsonb(i)),'[]') into before_issues from public.event_quality_issues i
   where i.event_id=r.id and i.issue_code='NAMED_VENUE_UNLINKED' and i.status='open';
  perform set_config('app.actor','system:publisher-venue-reference-outxout:v1',true);
  update public.events e set venue_id=r.venue_id,updated_at=now(),
   field_provenance=coalesce(e.field_provenance,'{}')||jsonb_build_object('venue_id',jsonb_build_object(
    'source','publisher_venue_reference_outxout:v1','source_ref',r.venue_id,'at',now(),'human_reviewed',false,
    'event_source_id',r.event_source_id,'venue_source_id',r.venue_source_id,'publisher_venue_id',r.publisher_venue_id,
    'event_payload_hash',r.event_payload_hash,'venue_payload_hash',r.venue_payload_hash,'previous_value',e.venue_id))
   where e.id=r.id returning to_jsonb(e) into after_row;
  if after_row-array['venue_id','updated_at','field_provenance','geo_linked_at','safety_gated'] is distinct from
   r.old_event-array['venue_id','updated_at','field_provenance','geo_linked_at','safety_gated']
  then raise exception 'Publisher reference changed unrelated event fields %',r.id;end if;
  insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('event',r.id,'publisher_venue_reference_outxout:v1',r.old_event,after_row);
  for finding in select value old_row from jsonb_array_elements(before_reviews) loop
   update public.review_queue set status='resolved',resolved_at=coalesce(resolved_at,now()),
    details=coalesce(details,'{}')||jsonb_build_object('resolution','publisher_venue_reference_outxout:v1',
     'venue_id',r.venue_id,'resolved_automatically',true,'human_reviewed',false)
    where id=(finding.old_row->>'id')::uuid returning to_jsonb(review_queue) into after_row;
   insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    values('review_queue',(finding.old_row->>'id')::uuid,'publisher_venue_reference_outxout:v1',finding.old_row,after_row);
   review_count:=review_count+1;
  end loop;
  for finding in select value old_row from jsonb_array_elements(before_issues) loop
   update public.event_quality_issues set status='resolved',resolved_at=now(),
    resolution='Automatic repair: exact publisher venue ID, source street, city and country agree; no human review claimed'
    where id=(finding.old_row->>'id')::uuid returning to_jsonb(event_quality_issues) into after_row;
   insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    values('event_quality_issue',(finding.old_row->>'id')::uuid,'publisher_venue_reference_outxout:v1',finding.old_row,after_row);
   issue_count:=issue_count+1;
  end loop;
  update public.event_quality_current set issue_codes=array_remove(issue_codes,'NAMED_VENUE_UNLINKED'),
   open_issue_codes=array_remove(open_issue_codes,'NAMED_VENUE_UNLINKED') where event_id=r.id;
 end loop;
 return jsonb_build_object('dry_run',p_dry_run is distinct from false,'candidates',n,
  'linked_events',case when p_dry_run is false then n else 0 end,
  'resolved_review_findings',review_count,'resolved_quality_findings',issue_count,'event_ids',to_jsonb(selected_ids));
end $fn$;
revoke all on function api_private.reconcile_outxout_event_venues(integer,boolean) from public,anon,authenticated;
grant execute on function api_private.reconcile_outxout_event_venues(integer,boolean) to service_role;

do $hook$
declare d text; a text:=$a$jsonb_build_object('dry_run',p_dry_run,$a$;
begin
 d:=pg_get_functiondef('api_private.run_review_automatic_resolution(integer,boolean)'::regprocedure);
 if (length(d)-length(replace(d,a,'')))/length(a)<>1 then raise exception 'Automatic resolution return changed';end if;
 execute replace(d,a,'jsonb_build_object(''outxout_venue_references'',api_private.reconcile_outxout_event_venues(v_limit,p_dry_run)) || '||a);
end $hook$;
