begin;
create temp table cities on commit drop as select 1 id,1 country_id,'One' name,'Right' region_name,'real' shell_status,null::int duplicate_of_id;
create temp table venues on commit drop as select 2 id,1 city_id,1 country_id,'One' city,'Right' state,'test' external_id,'fixture' data_source,10 latitude,20 longitude;
create temp table venue_sources on commit drop as select * from (values
 (1,2,true,'fixture','a'),(2,2,false,'secondary','b')) s(id,venue_id,is_primary,source_slug,payload_hash);
create temp table review_queue on commit drop as select 'city' entity_type,3 entity_id,'resolved' status,'city_link_conflict' review_type,
 jsonb_build_object('rule','verified_location_221','location_receipts',jsonb_build_array(md5(jsonb_build_array(
  2,1,'fixture','test',1,'One','Right',10,20,3,'Other','Wrong',30,40,
  '[[1,"fixture",true,"a"],[2,"secondary",false,"b"]]'::jsonb)::text))) details;
do $test$
begin
 execute replace(replace(pg_get_functiondef('api_private.keep_verified_location_replay()'::regprocedure),
  'api_private.keep_verified_location_replay','pg_temp.keep_verified_location_replay'),'public.','pg_temp.');
 create trigger replay before update on pg_temp.venues for each row execute function pg_temp.keep_verified_location_replay();
 update pg_temp.venues set city_id=3,city='Other',state='Wrong',latitude=30,longitude=40;
 if not exists(select from pg_temp.venues where (city_id,city,state,latitude,longitude)=(1,'One','Right',10,20)) then raise exception 'Replay accepted';end if;
 update pg_temp.venues set city_id=3,city='Other',state='Wrong',latitude=30,longitude=41;
 if not exists(select from pg_temp.venues where longitude=41) then raise exception 'New point blocked';end if;
 update pg_temp.venues set city_id=1,city='One',state='Right',latitude=10,longitude=20;
 update pg_temp.venue_sources set payload_hash='changed' where id=2;
 update pg_temp.venues set city_id=3,city='Other',state='Wrong',latitude=30,longitude=40;
 if not exists(select from pg_temp.venues where city_id=3) then raise exception 'Changed secondary source blocked';end if;
end $test$;
rollback;
