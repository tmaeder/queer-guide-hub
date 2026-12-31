begin;
create temp table cities as select 1 id,1 country_id,'New' name,'Region' region_name,'real' shell_status,null::int duplicate_of_id;
create temp table venues as select 2 id,1 city_id,1 country_id,'New' city,'Region' state,'test' external_id,'fixture' data_source,10 latitude,20 longitude;
create temp table venue_sources as select 1 id,2 venue_id,true is_primary,'fixture' source_slug,'a' payload_hash;
create temp table review_queue as select 'venue' entity_type,2 entity_id,'resolved' status,'city_link_conflict' review_type,
 jsonb_build_object('rule','verified_local_name_199','linked_city','Old','location_receipts',jsonb_build_array(md5(jsonb_build_array(
  2,1,'fixture','test',1,'New','Region',10,20,1,'Old','Region',10,20,
  '[[1,"fixture",true,"a"]]'::jsonb)::text))) details;
do $test$
begin
 execute replace(replace(pg_get_functiondef('api_private.keep_verified_location_replay()'::regprocedure),
  'api_private.keep_verified_location_replay','pg_temp.keep_verified_location_replay'),'public.','pg_temp.');
 create trigger replay before update of city on pg_temp.venues for each row execute function pg_temp.keep_verified_location_replay();
 update pg_temp.venues set city='Old';
 if (select city from pg_temp.venues)<>'New' then raise exception 'Stale name restored'; end if;
 update pg_temp.venues set city='Different';
 if (select city from pg_temp.venues)<>'Different' then raise exception 'Unrelated name blocked'; end if;
 update pg_temp.venues set city='New';
 update pg_temp.venue_sources set payload_hash='changed';
 update pg_temp.venues set city='Old';
 if (select city from pg_temp.venues)<>'Old' then raise exception 'Changed source blocked'; end if;
end $test$;
rollback;
