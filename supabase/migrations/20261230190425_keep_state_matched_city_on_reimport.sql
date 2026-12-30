-- Prevent an importer from replacing a state-matched US city by a homonym.
-- Actual moves, new source identities and merged-city redirects remain possible.
create function api_private.keep_state_matched_city()
returns trigger language plpgsql security invoker set search_path='' as $fn$
begin
 if exists (
  select from public.cities current_city
  join public.countries country on country.id=current_city.country_id and country.code='US'
  join public.geo_subdivisions s on s.code=current_city.region_code and s.country_code='US'
  join public.cities candidate on candidate.id=new.city_id and candidate.country_id=country.id
  where current_city.id=old.city_id and country.id=new.country_id
   and current_city.name=new.city and candidate.name=new.city and s.name=new.state
   and current_city.region_code like 'US-%' and candidate.region_code like 'US-%'
   and current_city.region_code<>candidate.region_code
   and current_city.duplicate_of_id is null and current_city.shell_status='real'
   and candidate.duplicate_of_id is null and candidate.shell_status='real'
 ) then new.city_id:=old.city_id;end if;
 return new;
end $fn$;
revoke all on function api_private.keep_state_matched_city() from public,anon,authenticated;
create trigger a0_keep_state_matched_city before update of city_id on public.venues
 for each row when (
  current_user='service_role' and old.city_id<>new.city_id and old.country_id=new.country_id
  and old.data_source='gays-cruising' and new.data_source=old.data_source
  and old.external_id=new.external_id and old.name=new.name
  and old.safety_gated and new.safety_gated and old.gated_location_private and new.gated_location_private
  and old.duplicate_of_id is null and new.duplicate_of_id is null
  and old.city=new.city and old.state=new.state and new.city_raw is null
  and new.address is null and new.postal_code is null and new.city_place_id is null
 ) execute function api_private.keep_state_matched_city();
