-- Reject exact replays even after a new point has been established.
-- Retain that point only for the unchanged venue and location.
CREATE OR REPLACE FUNCTION api_private.prevent_repeated_bad_pin()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if exists (
  select from public.review_queue r where r.entity_id=new.id
   and r.entity_type='venue' and r.review_type='city_link_corrected'
   and r.status='resolved' and r.details ? 'rejected_pin'
   and r.details->>'rejected_pin'=md5(jsonb_build_array(new.name,new.address,new.city_id,new.country_id,
     new.state,new.postal_code,new.latitude::float8,new.longitude::float8)::text)
 ) then
  new.latitude:=old.latitude;
  new.longitude:=old.longitude;
  new.geocode_attempted:=case when old.latitude is null then true else old.geocode_attempted end;
 end if;
 return new;
end $function$;
revoke all on function api_private.prevent_repeated_bad_pin() from public, anon, authenticated;

create or replace trigger a00_block_repeated_bad_pin
before update of latitude,longitude on public.venues
for each row when (
 current_user='service_role'
 and ((old.latitude is null and old.longitude is null)
      or (old.latitude is not null and old.longitude is not null
          and old.name is not distinct from new.name and old.state is not distinct from new.state
          and (old.latitude<>new.latitude or old.longitude<>new.longitude)))
 and new.latitude is not null and new.longitude is not null
 and new.duplicate_of_id is null and not new.safety_gated and not new.gated_location_private
 and new.city_id=old.city_id and new.country_id=old.country_id
 and new.address is not distinct from old.address
 and new.postal_code is not distinct from old.postal_code
) execute function api_private.prevent_repeated_bad_pin();
