-- /city/forst describes Forst (Lausitz) in Brandenburg: name, text, population, postcode and Wikidata
-- entry all agree, and the row was created from the birthplace "Forst (Lausitz)". Its coordinates lie
-- in the Eifel, 563 km away, where another place has the same name. Region, airport and three venues
-- followed the wrong point.
--
-- The coordinates come from the row's own Wikipedia evidence. The first venue goes back to the city its
-- source gave (read from the stored source record, not written here, because its location is only shown
-- to members; the privacy trigger stores the city's centre). The second goes to the city its second
-- source names. The third has no place in its source at all, so the guessed German one is removed.
do $fix$
declare
 v_city constant uuid := '011e77ef-d24b-4aab-b2cc-43b68599e1f5';
 v_moved constant uuid := '0586a879-b813-4403-b284-102bee1414c9';
 v_named constant uuid := 'ea050f30-2372-476a-a852-0d5c9307b9c3';
 v_unplaced constant uuid := 'cc332b94-639d-4517-8a4f-1a5db7e76b64';
 v_target uuid; v_point jsonb; v_n integer;
begin
 -- Already corrected, or another database: nothing to do.
 if not exists(select 1 from public.cities where id=v_city and wikidata_qid='Q572545' and latitude between 50.2 and 50.3) then
  raise notice 'Forst is already corrected or absent';return;end if;

 select s.payload#>'{normalized,location}' into v_point from public.venue_sources s
 where s.venue_id=v_moved and s.payload#>>'{normalized,location,lat}' is not null order by s.is_primary desc limit 1;
 select c.id into v_target from public.cities c join public.countries co on co.id=c.country_id
 where co.code='DE' and c.duplicate_of_id is null and c.name=v_point->>'city'
  and public.haversine_m(c.latitude::numeric,c.longitude::numeric,(v_point->>'lat')::numeric,(v_point->>'lng')::numeric)<15000;
 if v_target is null then raise exception 'No city matches the source of the first venue';end if;
 update public.venues set latitude=(v_point->>'lat')::numeric,longitude=(v_point->>'lng')::numeric,
  city_id=v_target,city=v_point->>'city',state=v_point->>'state',postal_code=null,
  enrichment_status=coalesce(enrichment_status,'{}')||jsonb_build_object('location_corrected',
   jsonb_build_object('at',now(),'by','migration:99991798313318','reason','source location restored'))
 where id=v_moved and city_id=v_city;

 select c.id into v_target from public.cities c join public.countries co on co.id=c.country_id
 where co.code='DE' and c.duplicate_of_id is null and c.name=(select s.payload#>>'{normalized,location,city}'
  from public.venue_sources s where s.venue_id=v_named and coalesce(s.payload#>>'{normalized,location,city}','')<>'' limit 1);
 if v_target is null then raise exception 'No city matches the source of the second venue';end if;
 update public.venues set city_id=v_target,city=(select name from public.cities where id=v_target),
  enrichment_status=coalesce(enrichment_status,'{}')||jsonb_build_object('location_corrected',
   jsonb_build_object('at',now(),'by','migration:99991798313318','reason','city named by source'))
 where id=v_named and city_id=v_city;

 update public.venues set city_id=null,city=null,state=null,postal_code=null,country_id=null,country=null,needs_attention=true,
  enrichment_status=coalesce(enrichment_status,'{}')||jsonb_build_object('location_corrected',
   jsonb_build_object('at',now(),'by','migration:99991798313318','reason','source names no place'))
 where id=v_unplaced and city_id=v_city;

 -- The airport job fills the nearest airport again once its marker is gone; so does the identity check.
 update public.cities set latitude=(field_provenance#>>'{coords,value,lat}')::numeric,longitude=(field_provenance#>>'{coords,value,lng}')::numeric,
  region_name='Brandenburg',airport_codes=null,major_airport_code=null,nearest_airport_codes=null,nearest_airport_km=null,
  transportation_info=coalesce(transportation_info,'{}'::jsonb)-'airports',
  safety_notes=regexp_replace(safety_notes,'\s*Forst has \d+ LGBTQ\+ venues?\.',''),
  enrichment_status=coalesce(enrichment_status,'{}')-'airports'-'city_identity_autonomy',
  field_provenance=(field_provenance-'airport_codes'-'major_airport_code')||jsonb_build_object('location_corrected',
   jsonb_build_object('at',now(),'by','migration:99991798313318','from',jsonb_build_object('lat',latitude,'lng',longitude,'region',region_name,'safety_notes',safety_notes)))
 where id=v_city;

 select count(*) into v_n from public.venues where city_id=v_city;
 if v_n<>0 then raise exception '% venues are still on Forst',v_n;end if;
 if not exists(select 1 from public.cities where id=v_city and latitude between 51.7 and 51.8 and longitude between 14.6 and 14.7
   and region_name='Brandenburg' and safety_notes not like '%LGBTQ+ venue%') then raise exception 'Forst was not corrected';end if;
 if exists(select 1 from public.venues v join public.cities c on c.id=v.city_id where v.id=v_moved
   and public.haversine_m(v.latitude::numeric,v.longitude::numeric,c.latitude::numeric,c.longitude::numeric)>15000) then
  raise exception 'The first venue is not near its city';end if;
end $fix$;
