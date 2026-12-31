begin;
-- Redirect only the test copy to isolated synthetic records.
create temp table venues on commit drop as
 select gen_random_uuid() id,'Venue' name,'1 Main St' address,'12345' postal_code,
 'https://example.org' website,false safety_gated,false gated_location_private,null::uuid duplicate_of_id;
create temp table events on commit drop as
 select id,name as title,address,postal_code,website,safety_gated,gated_location_private,
 duplicate_of_id,null::uuid venue_id,timestamptz '2026-12-01 10:00:00+00' start_date from pg_temp.venues;
do $test$
declare
 src text:=pg_get_functiondef('api_private.distance_postal_context(text,uuid)'::regprocedure);
 v uuid; original text; occurrence text;
begin
 execute replace(replace(replace(src,'api_private.distance_postal_context','pg_temp.distance_postal_context'),
   'public.venues','pg_temp.venues'),'public.events','pg_temp.events');
 select id into strict v from pg_temp.venues;
 original:=pg_temp.distance_postal_context('venue',v);
 occurrence:=pg_temp.distance_postal_context('event',v);
 if original is null or occurrence is null or original=occurrence
    or pg_temp.distance_postal_context('organization',v) is not null then raise exception 'Context scope failed'; end if;
 update pg_temp.venues set postal_code='10001';
 if pg_temp.distance_postal_context('venue',v)=original then raise exception 'Postcode ignored';end if;
 update pg_temp.venues set postal_code='12345',address='2 Main St';
 if pg_temp.distance_postal_context('venue',v)=original then raise exception 'Address ignored';end if;
 update pg_temp.events set start_date=start_date+interval '1 day';
 if pg_temp.distance_postal_context('event',v)=occurrence then raise exception 'Event changed';end if;
 update pg_temp.venues set gated_location_private=true;
 update pg_temp.events set safety_gated=true;
 if pg_temp.distance_postal_context('venue',v) is not null or pg_temp.distance_postal_context('event',v) is not null
 then raise exception 'Protected context exposed';end if;
end $test$;
rollback;
