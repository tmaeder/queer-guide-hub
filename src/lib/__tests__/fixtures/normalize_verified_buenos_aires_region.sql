begin;
-- Isolate the capital rule from the full directory scan and test contradictory inputs.
create temporary table venues on commit drop as
 select gen_random_uuid() id,i,c.id city_id,c.country_id,c.name city,c.name city_raw,c.name state,
  'Viamonte'::text name,null::uuid duplicate_of_id,false safety_gated,i=2 gated_location_private,
  case when i=3 then -34.6 end latitude,null::numeric longitude,
  case when i=4 then 'La Plata' else '' end address,
  case when i=5 then '1900' else '1089' end postal_code,'other' category,'unknown' data_source
 from public.cities c cross join generate_series(1,9) i
 where c.name='Buenos Aires' and c.region_code='AR-C' and c.duplicate_of_id is null;
create temporary table venue_sources on commit drop as
 select id venue_id, '{"raw":{"name":"Viamonte","city":"Buenos Aires","country":"Argentina"},"normalized":{"location":{"city":"Buenos Aires"}}}'::jsonb payload from venues where i<>6
 union all select id,'{"raw":{"city":"La Plata"}}'::jsonb from venues where i=7
 union all select id,'{"normalized":{"location":{"state":"Buenos Aires Province"}}}'::jsonb from venues where i=8;
create temporary table review_queue on commit drop as
 select id entity_id,'venue' entity_type,'city_link_conflict' review_type,'pending' status,
  '{"manual_hold":true}'::jsonb details from venues where i=9;
create temporary table city_link_scan on commit drop as
 select id entity,city_id linked,'venue' kind,'region conflict' issue,'AR-B' expected,
  false restricted,null::uuid candidate,null::text new_state,null::text proof from venues;
do $test$
declare src text:=pg_get_functiondef('api_private.reconcile_city_links()'::regprocedure);
 anchor text:='update pg_temp.city_link_scan s set new_state=c.region_name';
begin
 src:=anchor||split_part(split_part(src,anchor,2),'  with state_receipts as materialized (',1);
 execute replace(replace(replace(src,'public.venues ','pg_temp.venues '),
   'public.venue_sources ','pg_temp.venue_sources '),'public.review_queue ','pg_temp.review_queue ');
 if (select array_agg(v.i) from pg_temp.city_link_scan s join pg_temp.venues v on v.id=s.entity
      where s.new_state is not null) is distinct from array[1] then raise exception 'Unsafe region repair';end if;
end $test$;
rollback;
