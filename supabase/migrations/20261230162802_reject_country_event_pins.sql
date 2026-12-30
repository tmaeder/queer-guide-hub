set local lock_timeout='3s';
-- Country defaults from https://developers.google.com/public-data/docs/canonical/countries_csv
-- A country point is not an event location. Keep addresses and city links intact.
create function api_private.discard_event_country_pin()
returns trigger language plpgsql security invoker set search_path='' as $body$
begin
 if exists (
  select from public.cities c join public.countries k on k.id=c.country_id
  where c.id=new.city_id and k.id=new.country_id and c.shell_status='real'
   and c.duplicate_of_id is null and lower(trim(new.city))=lower(c.name)
   and c.region_code=public.resolve_region_code(k.code,new.state)
   and round(new.latitude,4)=k.latitude and round(new.longitude,4)=k.longitude
   and public.haversine_m(new.latitude,new.longitude,c.latitude,c.longitude)>100000
 ) then
  new.latitude:=null;
  new.longitude:=null;
 end if;
 return new;
end $body$;
revoke all on function api_private.discard_event_country_pin() from public,anon,authenticated;

create trigger trg_events_country_pin before insert or update of latitude,longitude on public.events
for each row when (
 not new.safety_gated and new.venue_id is null and new.duplicate_of_id is null
 and nullif(trim(new.address),'') is not null and nullif(trim(new.postal_code),'') is not null
 and (new.latitude,new.longitude) in ((-25.274398,133.775136),(51.165691,10.451526))
) execute function api_private.discard_event_country_pin();
