-- Reuse exact transition and source checks for reviewed Google imports.
drop trigger a000_keep_reviewed_public_city_link on public.venues;
create trigger a000_keep_reviewed_public_city_link
before update of city_place_id,city_id,city,state,postal_code,latitude,longitude on public.venues
for each row when (current_user='service_role' and old.data_source in ('nude-places','google')
  and old.data_source=new.data_source and old.country_id=new.country_id
  and old.duplicate_of_id is null and new.duplicate_of_id is null
  and old.organization_id is null and new.organization_id is null
  and not old.safety_gated and not new.safety_gated
  and not old.gated_location_private and not new.gated_location_private
  and (old.city_place_id,old.city_id,old.city,old.state,old.postal_code,old.latitude,old.longitude)
      is distinct from (new.city_place_id,new.city_id,new.city,new.state,new.postal_code,new.latitude,new.longitude))
execute function api_private.keep_reviewed_public_city_link();
