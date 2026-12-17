-- OutxOut's metro labels can differ from the municipalities in its street
-- addresses. Use first-party address evidence for four exact publisher venues.
do $patch$
declare
 definition text:=pg_get_functiondef('api_private.reconcile_outxout_event_venues(integer,boolean)'::regprocedure);
 change record;
 update_start integer;
 provenance_start integer;
 update_end integer;
begin
 perform set_config('lock_timeout','5s',true);
 for change in select * from (values
  ($old$es.payload_hash event_payload_hash$old$,
   $new$proof.url municipality_url,proof.municipality,v.city_id venue_city_id,es.payload_hash event_payload_hash$new$),
  ($old$  where e.data_source='outxout' and e.venue_id is null and e.duplicate_of_id is null$old$,
   $new$  left join (values
   ('venue/eaglewiltonmanorsfortlauderdale','3846f9fe-a2d6-444c-b256-79198923e8c8','Fort Lauderdale','Wilton Manors',
    '2209 wilton dr','2209 wilton dr wilton manors fl 33305','https://eaglebarwm.com/contact-us/'),
   ('venue/theroostloungepalmsprings','5c702219-fc55-40db-b3c3-e2dee693d060','Palm Springs','Cathedral City',
    '68718 e palm canyon dr 203','68718 e palm canyon dr 203 cathedral city ca 92234','https://www.theroostcc.com/'),
   ('venue/artesiabarlosangeles','e1a91bc9-d7fd-43ea-80f4-ec62b5422dba','Los Angeles','Redondo Beach',
    '1995 artesia blvd','1995 artesia blvd redondo beach ca 90278','https://www.artesiabar.com/'),
   ('venue/oneelevenbarpalmsprings','cc53700a-eb5a-4b1a-a687-ca8a176e0939','Palm Springs','Cathedral City',
    '67555 e palm canyon dr a103','67555 e palm canyon dr a103 cathedral city ca 92234','https://oneelevenbar.com/')
  ) proof(source_entity_id,native_id,metro,municipality,street,event_street,url)
   on proof.source_entity_id=vs.source_entity_id and proof.native_id=es.payload#>>'{raw,venue_id}'
    and ci.name=proof.metro and v.city_id<>e.city_id and co.code='US'
    and (btrim(regexp_replace(lower(e.address),'[^[:alnum:]]+',' ','g'))||' ') like (proof.event_street||' %')
    and (btrim(regexp_replace(lower(v.address),'[^[:alnum:]]+',' ','g'))||' ') like (proof.street||' %')
    and exists (select 1 from public.cities municipality where municipality.id=v.city_id
     and municipality.country_id=e.country_id and municipality.name=proof.municipality
     and municipality.duplicate_of_id is null)
  where e.data_source='outxout' and e.venue_id is null and e.duplicate_of_id is null$new$),
  ($old$and v.city_id=e.city_id and v.country_id=e.country_id$old$,
   $new$and v.country_id=e.country_id
   and (v.city_id=e.city_id or (proof.url is not null
    and e.review_status='approved' and e.city=proof.metro and e.country='US'
    and e.latitude=ci.latitude and e.longitude=ci.longitude
    and e.field_provenance#>>'{latitude,source}'='derived:city_centroid'
    and e.field_provenance#>>'{longitude,source}'='derived:city_centroid'
    and case when pg_input_is_valid(e.field_provenance#>>'{latitude,value}','numeric')
     and pg_input_is_valid(e.field_provenance#>>'{longitude,value}','numeric')
     then e.latitude=(e.field_provenance#>>'{latitude,value}')::numeric
      and e.longitude=(e.field_provenance#>>'{longitude,value}')::numeric else false end
    and not (coalesce(e.field_provenance,'{}') ?| array['city_id','city','state'])
    and not exists(select 1 from public.content_revisions cr where cr.source_table='events' and cr.source_id=e.id
     and cr.actor_kind='human' and cr.changed_fields && array['city','state','latitude','longitude'])))$new$),
  ($old$and position(' '||btrim(regexp_replace(lower(v.address),'[^[:alnum:]]+',' ','g'))||' ' in
    ' '||btrim(regexp_replace(lower(e.address),'[^[:alnum:]]+',' ','g'))||' ')>0$old$,
   $new$and (proof.url is not null or position(' '||btrim(regexp_replace(lower(v.address),'[^[:alnum:]]+',' ','g'))||' ' in
    ' '||btrim(regexp_replace(lower(e.address),'[^[:alnum:]]+',' ','g'))||' ')>0)$new$),
  ($old$v.longitude::numeric)<=20000$old$,
   $new$v.longitude::numeric)<=case when proof.url is not null then 30000 else 20000 end$new$),
  ($old$'previous_value',e.venue_id))||case when r.copy_pin then$old$,
   $new$'previous_value',e.venue_id))||case when r.municipality_url is not null then jsonb_build_object(
    'city_id',jsonb_build_object('source','publisher_venue_reference_outxout:v1','source_ref',r.venue_id,
     'evidence_url',r.municipality_url,'previous_value',e.city_id,'value',r.venue_city_id,'at',now(),
     'human_reviewed',false)) else '{}'::jsonb end||case when r.copy_pin then$new$),
  ($old$  if after_row-array['venue_id','latitude','longitude','updated_at','field_provenance','geo_linked_at','safety_gated'] is distinct from
   r.old_event-array['venue_id','latitude','longitude','updated_at','field_provenance','geo_linked_at','safety_gated']$old$,
   $new$  if after_row-array['venue_id','latitude','longitude','city_id','city','state','updated_at','field_provenance','geo_linked_at','safety_gated'] is distinct from
   r.old_event-array['venue_id','latitude','longitude','city_id','city','state','updated_at','field_provenance','geo_linked_at','safety_gated']
  or (r.municipality_url is null and after_row->'city_id' is distinct from r.old_event->'city_id')
  or (r.municipality_url is null and after_row->'city' is distinct from r.old_event->'city')
  or (r.municipality_url is null and after_row->'state' is distinct from r.old_event->'state')
  or (r.municipality_url is not null and (not r.copy_pin or after_row->>'city_id' is distinct from r.venue_city_id::text
   or after_row->>'city' is distinct from r.municipality
   or after_row->>'safety_gated' is distinct from 'false'))$new$),
  ($old$Automatic repair: exact publisher venue ID, source street, city and country agree; no human review claimed$old$,
   $new$Automatic repair: verified publisher venue, street and municipality; no human review claimed$new$)
 ) as edits(before_sql,after_sql) loop
  if (length(definition)-length(replace(definition,change.before_sql,'')))/length(change.before_sql)<>1 then
   raise exception 'Publisher venue repair contract changed near %',left(change.before_sql,80);
  end if;
  definition:=replace(definition,change.before_sql,change.after_sql);
 end loop;
 update_start:=strpos(definition,'  update public.events e set venue_id=r.venue_id,updated_at=now(),');
 provenance_start:=strpos(definition,'   field_provenance=')+length('   field_provenance=');
 update_end:=strpos(definition,'   where e.id=r.id returning to_jsonb(e) into after_row;');
 if update_start=0 or provenance_start<=update_start or update_end<=provenance_start then
  raise exception 'Publisher venue provenance contract changed';
 end if;
 -- Keep city-column triggers scoped to events that actually change municipality.
 definition:=substr(definition,1,update_start-1)||$before$  if r.municipality_url is not null then
   update public.events e set venue_id=r.venue_id,city_id=r.venue_city_id,city=r.municipality,
    latitude=r.venue_latitude,longitude=r.venue_longitude,updated_at=now(),field_provenance=$before$
  ||substr(definition,provenance_start,update_end-provenance_start)
  ||$branch$   where e.id=r.id returning to_jsonb(e) into after_row;
  else
$branch$||substr(definition,update_start,update_end-update_start)
  ||$branch$   where e.id=r.id returning to_jsonb(e) into after_row;
  end if;$branch$||substr(definition,update_end+length('   where e.id=r.id returning to_jsonb(e) into after_row;'));
 execute definition;
end $patch$;
