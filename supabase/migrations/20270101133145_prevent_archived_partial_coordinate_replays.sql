-- Reviewed archival imports with incomplete source coordinates must not
-- restore a known bad pin. A new source or publication invalidates the guard.
create trigger a000_keep_reviewed_archived_pin
before update of latitude,longitude,state,postal_code,timezone on public.venues
for each row when (current_user='service_role'
  and old.review_status='archived' and new.review_status='archived'
  and old.data_source='unknown' and old.data_source=new.data_source
  and old.country_id=new.country_id and old.city_id=new.city_id
  and old.duplicate_of_id is null and new.duplicate_of_id is null
  and old.organization_id is null and new.organization_id is null
  and not old.safety_gated and not new.safety_gated
  and not old.gated_location_private and not new.gated_location_private
  and old.latitude is null and old.longitude is null
  and (new.latitude is not null or new.longitude is not null
       or (old.state,old.postal_code,old.timezone) is distinct from
          (new.state,new.postal_code,new.timezone)))
execute function api_private.keep_reviewed_public_city_link();
