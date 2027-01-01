-- A branch can be in a different town from its parent organization.
-- Require an exact reviewed transition and unchanged source hashes.
create trigger a000_keep_reviewed_branch_locality
before update of city_place_id,city_id,city,city_raw,state,postal_code,latitude,longitude on public.venues
for each row when (current_user='service_role' and old.data_source='spartacus'
  and old.data_source=new.data_source and old.external_id=new.external_id
  and old.organization_id=new.organization_id and old.country_id=new.country_id
  and old.review_status=new.review_status and old.review_status in ('pending','approved')
  and old.duplicate_of_id is null and new.duplicate_of_id is null
  and not old.safety_gated and not new.safety_gated
  and not old.gated_location_private and not new.gated_location_private
  and (old.city_place_id,old.city_id,old.city,old.city_raw,old.state,old.postal_code,old.latitude,old.longitude)
      is distinct from (new.city_place_id,new.city_id,new.city,new.city_raw,new.state,new.postal_code,new.latitude,new.longitude))
execute function api_private.keep_reviewed_public_city_link();
