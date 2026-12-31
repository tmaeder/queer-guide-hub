-- Only opt-in venue receipts tolerate case and surrounding spaces in incoming
-- labels. Keep identity, approved location, coordinates and source set exact.
CREATE OR REPLACE FUNCTION api_private.keep_verified_location_replay()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare proof text; label_proof text;
begin
 select md5(jsonb_build_array(old.id,old.country_id,old.data_source,old.external_id,
   old.city_id,old.city,old.state,old.latitude,old.longitude,
   new.city_id,new.city,new.state,new.latitude,new.longitude,
   jsonb_agg(jsonb_build_array(s.id,s.source_slug,s.is_primary,s.payload_hash) order by s.id))::text),
   md5(jsonb_build_array(old.id,old.country_id,old.data_source,old.external_id,
     old.city_id,old.city,old.state,old.latitude,old.longitude,
     new.city_id,lower(btrim(new.city)),lower(btrim(new.state)),new.latitude,new.longitude,
     jsonb_agg(jsonb_build_array(s.id,s.source_slug,s.is_primary,s.payload_hash) order by s.id))::text)
 into proof,label_proof from public.venue_sources s where s.venue_id=old.id
 having count(*)>0 and count(*)=count(s.payload_hash) and bool_or(s.is_primary);
 if proof is not null and exists (
  select from public.review_queue q
  where q.review_type='city_link_conflict' and q.status='resolved'
   and ((q.entity_type='venue' and q.entity_id=old.id)
     or (q.entity_type='city' and
       (q.entity_id=new.city_id or (q.details->>'rule'='verified_capital_195'
         and old.city_id=new.city_id and old.city<>new.city))))
   and ((q.details->>'rule'='verified_normalized_labels' and q.entity_type='venue'
         and (q.details->'location_receipts') ? label_proof)
    or ((q.details->>'rule'='verified_location_221'
     or (q.details->>'rule'='verified_capital_195' and q.entity_type='city'
         and (q.details->'member_ids') ? old.id::text)
     or (q.details->>'rule'='verified_local_name_199' and q.entity_type='venue'
         and q.details->>'linked_city'=new.city and old.city<>new.city)
     or (q.details->>'rule'='verified_municipality_202'
         and old.city_id<>new.city_id
         and (old.state=new.state or exists (
           select from public.cities rejected
           where rejected.id=new.city_id and rejected.country_id=old.country_id
             and rejected.name=new.city and rejected.region_name=new.state
             and rejected.shell_status='real' and rejected.duplicate_of_id is null
         ))))
   and (q.details->'location_receipts') ? proof))
 ) and exists (
  select from public.cities c where c.id=old.city_id and c.country_id=old.country_id
   and c.name=old.city and c.region_name=old.state and c.shell_status='real'
   and c.duplicate_of_id is null
 ) then
  new.city_id:=old.city_id;
  new.city:=old.city;
  new.state:=old.state;
  new.latitude:=old.latitude;
  new.longitude:=old.longitude;
 end if;
 return new;
end $function$;
