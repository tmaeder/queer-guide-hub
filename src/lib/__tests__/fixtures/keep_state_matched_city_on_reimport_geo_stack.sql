begin;
create temp table countries on commit drop as select 1 id,'US' code;
create temp table geo_subdivisions on commit drop as select 'US-OR' code,'US' country_code,'Oregon' name;
create temp table cities on commit drop as select *,id latitude,-id longitude from (values
 (1,'Albany','US-OR'),(2,'Albany','US-NY'),(3,'Salem','US-OR')) z(id,name,region_code)
 cross join (select 1 country_id,null::int duplicate_of_id,'real' shell_status) t;
create temp table venues on commit drop as select 1 city_id,1 country_id,'Albany' city,'Oregon' state,1 latitude,-1 longitude;
do $test$
declare src text:=pg_get_functiondef('api_private.keep_state_matched_city()'::regprocedure);
begin
 execute replace(replace(src,'api_private.keep_state_matched_city','pg_temp.keep_state_matched_city'),'public.','pg_temp.');
 create trigger test_link before update of city_id on pg_temp.venues for each row execute function pg_temp.keep_state_matched_city();
 update pg_temp.venues set city_id=2,latitude=2,longitude=-2;
 if (select city_id from pg_temp.venues) is distinct from 1 then raise exception 'Namesake accepted';end if;
 if exists(select from pg_temp.venues where latitude<>1 or longitude<>-1) then raise exception 'Wrong centre';end if;
 update pg_temp.venues set city_id=2,latitude=2,longitude=-3;
 if exists(select from pg_temp.venues where city_id<>1 or latitude<>2 or longitude<>-3) then raise exception 'Independent point lost';end if;
 update pg_temp.venues set city_id=2,state='New York';
 if (select city_id from pg_temp.venues) is distinct from 2 then raise exception 'State change blocked';end if;
 update pg_temp.venues set city_id=1,state='Oregon';
 update pg_temp.cities set duplicate_of_id=2 where id=1;
 update pg_temp.venues set city_id=2;
 if (select city_id from pg_temp.venues) is distinct from 2 then raise exception 'Redirect blocked';end if;
 if has_function_privilege('authenticated','api_private.keep_state_matched_city()','execute')
 or has_function_privilege('anon','api_private.keep_state_matched_city()','execute') then raise exception 'ACL';end if;
end $test$;
rollback;
