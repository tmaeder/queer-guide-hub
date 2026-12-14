-- A recorded city centroid is an approximation, not conflicting venue evidence.
-- Replace only the exact generated value with country-checked canonical pins.
set local lock_timeout='5s';
do $patch$
declare d text; centroid text:=$c$case when e.field_provenance#>>'{latitude,source}'='derived:city_centroid'
    and e.field_provenance#>>'{longitude,source}'='derived:city_centroid'
    and pg_input_is_valid(e.field_provenance#>>'{latitude,value}','numeric')
    and pg_input_is_valid(e.field_provenance#>>'{longitude,value}','numeric')
   then e.latitude=(e.field_provenance#>>'{latitude,value}')::numeric
    and e.longitude=(e.field_provenance#>>'{longitude,value}')::numeric else false end$c$;
 a text:=$a$to_jsonb(e) old_event,es.payload#>>'{raw,venue_id}' publisher_venue_id$a$;
 b text:=$b$public.haversine_m(e.latitude::numeric,e.longitude::numeric,v.latitude::numeric,v.longitude::numeric)<=100)$b$;
 c text:=$c$update public.events e set venue_id=r.venue_id,updated_at=now(),$c$;
 p text:=$p$'event_payload_hash',r.event_payload_hash,'venue_payload_hash',r.venue_payload_hash,'previous_value',e.venue_id))$p$;
begin
 d:=pg_get_functiondef('api_private.reconcile_outxout_event_venues(integer,boolean)'::regprocedure);
 if position(a in d)=0 or position(b in d)=0 or position(c in d)=0 or position(p in d)=0
 then raise exception 'Publisher coordinate contract changed';end if;
 d:=replace(d,a,a||',v.latitude venue_latitude,v.longitude venue_longitude,'||centroid||' copy_pin');
 d:=replace(d,b,$b$public.haversine_m(e.latitude::numeric,e.longitude::numeric,v.latitude::numeric,v.longitude::numeric)<=100
    or ($b$||centroid||$b$
     and v.latitude between -90 and 90 and v.longitude between -180 and 180 and (v.latitude<>0 or v.longitude<>0)
     and public.haversine_m(e.latitude::numeric,e.longitude::numeric,v.latitude::numeric,v.longitude::numeric)<=20000
     and exists(select 1 from public.geo_country_at(v.latitude,v.longitude) g where g.iso_a2=co.code)
     and not exists(select 1 from public.content_revisions cr where cr.source_table='events' and cr.source_id=e.id
      and cr.actor_kind='human' and cr.changed_fields && array['latitude','longitude'])))$b$);
 d:=replace(d,c,c||E'\n   latitude=case when r.copy_pin then r.venue_latitude else e.latitude end,\n   longitude=case when r.copy_pin then r.venue_longitude else e.longitude end,');
 d:=replace(d,p,p||$p$||case when r.copy_pin then jsonb_build_object(
    'latitude',jsonb_build_object('source','publisher_venue_reference_outxout:v1','source_ref',r.venue_id,'value',r.venue_latitude,
     'previous_value',e.latitude,'previous_provenance',e.field_provenance->'latitude','at',now(),'human_reviewed',false),
    'longitude',jsonb_build_object('source','publisher_venue_reference_outxout:v1','source_ref',r.venue_id,'value',r.venue_longitude,
     'previous_value',e.longitude,'previous_provenance',e.field_provenance->'longitude','at',now(),'human_reviewed',false))else '{}'::jsonb end$p$);
 d:=replace(d,$a$array['venue_id','updated_at','field_provenance','geo_linked_at','safety_gated']$a$,
  $a$array['venue_id','latitude','longitude','updated_at','field_provenance','geo_linked_at','safety_gated']$a$);
 d:=replace(d,$a$then raise exception 'Publisher reference changed unrelated event fields %',r.id;end if;$a$,
  $a$or (not r.copy_pin and (after_row->'latitude' is distinct from r.old_event->'latitude'
    or after_row->'longitude' is distinct from r.old_event->'longitude'))
   then raise exception 'Publisher reference changed unrelated event fields %',r.id;end if;$a$);
 execute d;
end $patch$;
