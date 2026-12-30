begin;
create temp table cities on commit drop as select 1 id,1 country_id,'One' name,'Right' region_name,'real' shell_status,null::int duplicate_of_id;
create temp table venues on commit drop as select 2 id,1 city_id,1 country_id,'One' city,'Right' state,'test' external_id,'fixture' data_source;
create temp table venue_sources on commit drop as select 1 id,2 venue_id,true is_primary,'fixture' source_slug,'proof' payload_hash;
create temp table review_queue on commit drop as select 'city' entity_type,1 entity_id,'resolved' status,'city_link_conflict' review_type,
 jsonb_build_object('rule','verified_district_267','region_receipts',jsonb_build_array(md5(jsonb_build_array(2,1,1,'test','Right','Wrong',jsonb_build_array('proof'))::text))) details;
do $test$
begin
 if api_private.verified_city_boundary('Panguipulli','9de13693853c2457e602a9493d42532b') is not true
 or api_private.verified_city_boundary('Pelileo','8aeb331a097fc957e3d9f9fc7d583c26') is not true
 or api_private.verified_city_boundary('Lambaré','57717337a7db2795fc5913ed969efd47') is not true
 or api_private.verified_city_boundary('Pelileo','changed') is not false then raise exception 'Boundary';end if;
 execute replace(replace(pg_get_functiondef('api_private.keep_verified_import_region()'::regprocedure),
  'api_private.keep_verified_import_region','pg_temp.keep_verified_import_region'),'public.','pg_temp.');
 create trigger replay before update on pg_temp.venues for each row execute function pg_temp.keep_verified_import_region();
 update pg_temp.venues set state='Wrong';
 if (select state from pg_temp.venues) is distinct from 'Right' then raise exception 'Replay';end if;
 update pg_temp.review_queue set details=details||'{"rule":"district_igac_287"}'::jsonb;
 update pg_temp.venues set state='Wrong';
 if (select state from pg_temp.venues) is distinct from 'Right' then raise exception 'Prior receipt';end if;
 update pg_temp.venues set state='Different';
 if (select state from pg_temp.venues) is distinct from 'Different' then raise exception 'New state';end if;
 update pg_temp.venues set state='Right';
 update pg_temp.venue_sources set payload_hash='new';
 update pg_temp.venues set state='Wrong';
 if (select state from pg_temp.venues) is distinct from 'Wrong' then raise exception 'Changed source';end if;
 if has_function_privilege('anon','api_private.keep_verified_import_region()','execute') or has_function_privilege('authenticated','api_private.keep_verified_import_region()','execute') then raise exception 'ACL';end if;
end $test$;
rollback;
