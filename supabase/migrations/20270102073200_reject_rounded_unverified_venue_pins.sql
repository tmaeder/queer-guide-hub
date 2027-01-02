CREATE OR REPLACE FUNCTION api_private.keep_reviewed_public_city_link()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  previous_key text := api_private.reviewed_location_key('venues',to_jsonb(old)) || ':';
  receipt text := previous_key || api_private.reviewed_location_key('venues',to_jsonb(new));
  rounded_pin text;
begin
  -- Only opted-in corrections from an empty map location tolerate rounding.
  if old.latitude is null and old.longitude is null
    and new.latitude is not null and new.longitude is not null then
    rounded_pin := previous_key || api_private.reviewed_location_key('venues',
      to_jsonb(new) || jsonb_build_object('latitude',round(new.latitude::numeric,5),
                                         'longitude',round(new.longitude::numeric,5)));
  end if;
  if exists (
    select from public.review_queue q
    where q.entity_type='venue' and q.entity_id=old.id
      and q.review_type='city_link_conflict' and q.status='resolved'
      and ((q.details->'verified_transitions') ? receipt
        or (rounded_pin is not null and (q.details->'rejected_rounded_pins') ? rounded_pin))
      and q.details->>'verified_sources'=(
        select md5(jsonb_agg(jsonb_build_array(s.id,s.source_slug,s.is_primary,s.payload_hash) order by s.id)::text)
        from public.venue_sources s where s.venue_id=old.id
        having count(*)=count(nullif(s.payload_hash,'')) and bool_or(s.is_primary and s.source_slug=old.data_source)
      )
  ) then
    new.city_place_id:=old.city_place_id;
    new.city_id:=old.city_id;
    new.city:=old.city;
    new.city_raw:=old.city_raw;
    new.state:=old.state;
    new.postal_code:=old.postal_code;
    new.address:=old.address;
    new.latitude:=old.latitude;
    new.longitude:=old.longitude;
    new.timezone:=old.timezone;
  end if;
  return new;
end $function$;
