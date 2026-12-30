set local lock_timeout='3s';
-- Consult only explicitly rejected coordinates from verified corrections.
create index review_queue_rejected_venue_pin on public.review_queue(entity_id)
 where entity_type='venue' and review_type='city_link_corrected'
 and status='resolved' and details ? 'rejected_pin';

create function api_private.prevent_repeated_bad_pin()
returns trigger language plpgsql security invoker set search_path='' as $guard$
begin
 if exists (
  select from public.review_queue r where r.entity_id=new.id
   and r.entity_type='venue' and r.review_type='city_link_corrected'
   and r.status='resolved' and r.details ? 'rejected_pin'
   and r.details->>'rejected_pin'=md5(jsonb_build_array(new.name,new.address,new.city_id,new.country_id,
     new.state,new.postal_code,new.latitude::float8,new.longitude::float8)::text)
 ) then
  new.latitude:=null;
  new.longitude:=null;
  new.geocode_attempted:=true;
 end if;
 return new;
end $guard$;
revoke all on function api_private.prevent_repeated_bad_pin() from public,anon,authenticated;

create trigger a00_block_repeated_bad_pin before update of latitude,longitude on public.venues
for each row when (
 current_user='service_role' and old.latitude is null and old.longitude is null
 and new.latitude is not null and new.longitude is not null
 and new.duplicate_of_id is null and not new.safety_gated and not new.gated_location_private
 and new.city_id=old.city_id and new.country_id=old.country_id
 and new.address=old.address and new.postal_code=old.postal_code
) execute function api_private.prevent_repeated_bad_pin();
