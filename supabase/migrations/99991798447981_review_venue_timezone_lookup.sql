begin;

-- pg_timezone_names computes offsets for every zone on each scan. Cache only
-- names for repeated venue links. Newly added names still use the catalog.
create materialized view api_private.review_timezone_names as
 select name from pg_catalog.pg_timezone_names;
create unique index review_timezone_names_key on api_private.review_timezone_names(name);
revoke all on api_private.review_timezone_names from public,anon,authenticated,service_role;

create or replace function api_private.review_event_location_draft(p_event public.events,p_fields jsonb)
returns public.events language plpgsql stable set search_path='' as $fn$
declare e public.events:=p_event; city public.cities; country public.countries;
begin
 if jsonb_typeof(p_fields) is distinct from 'object' or exists(
  select 1 from jsonb_object_keys(p_fields) k where k not in
   ('venue_name','address','city','country','city_id','country_id','postal_code','timezone','latitude','longitude')) then
  raise exception 'Only event location fields may be corrected';end if;
 p_fields:=p_fields||(select coalesce(jsonb_object_agg(key,'null'::jsonb),'{}') from jsonb_each(p_fields)
  where key in ('city_id','country_id','latitude','longitude') and value='""'::jsonb);
 e:=jsonb_populate_record(e,p_fields);
 if e.city_id is not null then
  select * into city from public.cities where id=e.city_id and duplicate_of_id is null;
  if not found or (e.country_id is not null and e.country_id is distinct from city.country_id) then
   raise exception 'Choose a city in the selected country';end if;
  e.city:=city.name;e.country_id:=city.country_id;
  if nullif(e.timezone,'') is null or e.city_id is distinct from p_event.city_id then e.timezone:=city.timezone;end if;
 end if;
 if e.country_id is not null then
  select * into country from public.countries where id=e.country_id;
  if not found then raise exception 'Choose a current country';end if;
  e.country:=country.code;
 end if;
 if (e.latitude is null)<>(e.longitude is null) or e.latitude not between -90 and 90 or e.longitude not between -180 and 180
  or (e.latitude=0 and e.longitude=0) then raise exception 'Choose a valid map point';end if;
 if nullif(e.timezone,'') is not null then
  if exists(select 1 from api_private.review_timezone_names where name=e.timezone) then
   -- Confirm cached names still resolve after tzdata updates.
   begin
    perform pg_catalog.timezone(e.timezone,now());
   exception when invalid_parameter_value then
    raise exception 'Choose a valid timezone';
   end;
  elsif not exists(select 1 from pg_catalog.pg_timezone_names where name=e.timezone) then
   raise exception 'Choose a valid timezone';
  end if;
 end if;
 return e;
end $fn$;

commit;
