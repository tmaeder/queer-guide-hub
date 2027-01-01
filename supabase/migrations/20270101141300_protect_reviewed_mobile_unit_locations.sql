-- A mobile service label is not a street address. Only reject an exact
-- previously reviewed location replay while the provider is unchanged.
create trigger a000_reviewed_mobile_unit
before update of latitude,longitude,postal_code on public.organizations
for each row when (current_user='service_role'
  and old.primary_venue_id is null and new.primary_venue_id is null
  and old.duplicate_of_id is null and new.duplicate_of_id is null
  and not old.safety_gated and not new.safety_gated
  and not old.gated_location_private and not new.gated_location_private
  and old.website=new.website and old.city_id=new.city_id
  and old.address='Mobile medical unit' and new.address=old.address
  and old.latitude is null and old.longitude is null and old.postal_code is null
  and (new.latitude is not null or new.longitude is not null or new.postal_code is not null))
execute function api_private.keep_reviewed_location_transition('organizations','organization');
