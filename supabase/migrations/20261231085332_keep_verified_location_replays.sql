-- A group can contain multiple providers and only some members may be corrected.
-- Bind each decision to the full source set and the exact rejected import.
create function api_private.keep_verified_location_replay()
returns trigger language plpgsql security invoker set search_path='' as $fn$
declare proof text;
begin
 select md5(jsonb_build_array(old.id,old.country_id,old.data_source,old.external_id,
   old.city_id,old.city,old.state,old.latitude,old.longitude,
   new.city_id,new.city,new.state,new.latitude,new.longitude,
   jsonb_agg(jsonb_build_array(s.id,s.source_slug,s.is_primary,s.payload_hash) order by s.id))::text)
 into proof from public.venue_sources s where s.venue_id=old.id
 having count(*)>0 and count(*)=count(s.payload_hash) and bool_or(s.is_primary);
 if proof is not null and exists (
  select from public.review_queue q
  where q.review_type='city_link_conflict' and q.status='resolved'
   and ((q.entity_type='venue' and q.entity_id=old.id)
     or (q.entity_type='city' and q.entity_id=new.city_id))
   and q.details->>'rule'='verified_location_221'
   and (q.details->'location_receipts') ? proof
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
end $fn$;
revoke all on function api_private.keep_verified_location_replay() from public,anon,authenticated;
create trigger a0_keep_verified_location_replay before update of state,city_id on public.venues
 for each row when (current_user='service_role' and (old.state<>new.state or old.city_id<>new.city_id)
  and old.data_source in ('gays-cruising','gayout','spartacus','planet-randy','outxout')
  and old.data_source=new.data_source and old.external_id=new.external_id and old.name=new.name
  and old.country_id=new.country_id and old.city_place_id is not distinct from new.city_place_id
  and old.duplicate_of_id is null and new.duplicate_of_id is null
  and old.safety_gated and new.safety_gated and old.gated_location_private and new.gated_location_private
  and old.address is null and new.address is null and old.postal_code is null and new.postal_code is null
  and old.city_raw is null and new.city_raw is null)
 execute function api_private.keep_verified_location_replay();
