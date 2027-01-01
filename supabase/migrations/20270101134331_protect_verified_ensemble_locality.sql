drop trigger a000_keep_reviewed_locality on public.venues;
create trigger a000_keep_reviewed_locality
before update of city_place_id,city_id,city,city_raw,state,postal_code,latitude,longitude on public.venues
for each row when (current_user='service_role' and old.data_source in ('yelp','tripadvisor','lavenderatlas')
  and old.review_status=new.review_status and old.review_status in ('pending','approved')
  and old.data_source=new.data_source and old.country_id=new.country_id
  and old.duplicate_of_id is null and new.duplicate_of_id is null
  and old.organization_id is null and new.organization_id is null
  and not old.safety_gated and not new.safety_gated
  and not old.gated_location_private and not new.gated_location_private
  and (old.city_place_id,old.city_id,old.city,old.city_raw,old.state,old.postal_code,old.latitude,old.longitude)
      is distinct from (new.city_place_id,new.city_id,new.city,new.city_raw,new.state,new.postal_code,new.latitude,new.longitude))
execute function api_private.keep_reviewed_public_city_link();
