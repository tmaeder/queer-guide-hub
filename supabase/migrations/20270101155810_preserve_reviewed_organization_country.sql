CREATE OR REPLACE FUNCTION api_private.keep_reviewed_location_transition()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  anchor uuid;
  receipt text;
begin
  case tg_argv[0]
    when 'venues' then anchor:=old.organization_id;
    when 'events' then
      if new.description is distinct from old.description then return new; end if;
      anchor:=new.city_id;
    else anchor:=old.id;
  end case;
  receipt:=api_private.reviewed_location_key(tg_argv[0],to_jsonb(old)) || ':' ||
           api_private.reviewed_location_key(tg_argv[0],to_jsonb(new));
  if exists (
    select from public.review_queue q
    where q.entity_id=anchor and q.entity_type=tg_argv[1]
      and q.review_type='city_link_conflict' and q.status='resolved'
      and (q.details->'verified_transitions') ? receipt
  ) then
    -- A city rollback across countries must preserve the full verified location.
    if tg_argv[0]='organizations' then
      new.country_id:=old.country_id;
      new.city_place_id:=old.city_place_id;
      new.timezone:=old.timezone;
    elsif tg_argv[0]='events' then
      new.city_place_id:=old.city_place_id;
      new.country_id:=old.country_id;
      new.country:=old.country;
      if old.price_min is null and old.price_max is null and new.price_min is null and new.price_max is null then
        new.currency:=old.currency;
      end if;
      new.timezone:=old.timezone;
    end if;
    new.city_id:=old.city_id;
    new.state:=old.state;
    new.postal_code:=old.postal_code;
    new.address:=old.address;
    new.latitude:=old.latitude;
    new.longitude:=old.longitude;
    if tg_argv[0]<>'organizations' then new.city:=old.city; end if;
    if tg_argv[0]<>'hotels' then new.city_raw:=old.city_raw; end if;
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION api_private.keep_unverified_venue_unlinked()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if exists(select from public.review_queue q where q.entity_type='venue' and q.entity_id=old.id
    and q.review_type='verify_venue_location' and q.status='pending'
    and q.details->>'previous_city_id'=new.city_id::text
    and (q.details->'rejected_location') ? api_private.reviewed_location_key('venues',to_jsonb(new))) then
    -- A rejected link can also carry its old city label and postal fields.
    new.city_id:=null;
    new.city:=old.city;
    new.city_place_id:=old.city_place_id;
    new.state:=old.state;
    new.postal_code:=old.postal_code;
  end if;
  return new;
end $function$;
