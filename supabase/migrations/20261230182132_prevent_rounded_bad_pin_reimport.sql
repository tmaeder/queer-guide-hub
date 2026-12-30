-- Reimporters may round a rejected pin. Match only the same five-decimal
-- cell (about a metre) and recheck the original receipt against current fields.
create or replace function api_private.prevent_repeated_bad_pin()
returns trigger language plpgsql set search_path='' as $fn$
begin
 if exists (
  select from public.review_queue r where r.entity_id=new.id
   and r.entity_type='venue' and r.review_type='city_link_corrected'
   and r.status='resolved' and r.details ? 'rejected_pin'
   and (r.details->>'rejected_pin'=md5(jsonb_build_array(new.name,new.address,new.city_id,new.country_id,
     new.state,new.postal_code,new.latitude::float8,new.longitude::float8)::text)
    or case when jsonb_typeof(r.details->'previous_latitude')='number'
             and jsonb_typeof(r.details->'previous_longitude')='number' then
      round(new.latitude::numeric,5)=round((r.details->>'previous_latitude')::numeric,5)
      and round(new.longitude::numeric,5)=round((r.details->>'previous_longitude')::numeric,5)
      and r.details->>'rejected_pin'=md5(jsonb_build_array(new.name,new.address,new.city_id,new.country_id,
        new.state,new.postal_code,(r.details->>'previous_latitude')::float8,
        (r.details->>'previous_longitude')::float8)::text)
    else false end)
 ) then
  new.latitude:=old.latitude;
  new.longitude:=old.longitude;
  new.geocode_attempted:=case when old.latitude is null then true else old.geocode_attempted end;
 end if;
 return new;
end $fn$;
