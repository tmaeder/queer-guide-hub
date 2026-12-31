begin;
create temp table venues on commit drop as select gen_random_uuid() id,'Test' name,'Road' address,
 gen_random_uuid() city_id,gen_random_uuid() country_id,'State' state,'12345' postal_code,
 null::numeric latitude,null::numeric longitude,false geocode_attempted;
create temp table review_queue on commit drop as select id entity_id,'venue' entity_type,
 'city_link_corrected' review_type,'resolved' status,
 jsonb_build_object('previous_latitude',41.1234567,'previous_longitude',-72.888884,
 'rejected_pin',md5(jsonb_build_array(name,address,city_id,country_id,state,postal_code,
 41.1234567::float8,-72.888884::float8)::text)) details from pg_temp.venues;
do $test$
begin
 execute replace(replace(pg_get_functiondef('api_private.prevent_repeated_bad_pin()'::regprocedure),
   'api_private.prevent_repeated_bad_pin','pg_temp.prevent_repeated_bad_pin'),'public.review_queue','pg_temp.review_queue');
 create trigger test_pin before update of latitude,longitude on pg_temp.venues
 for each row execute function pg_temp.prevent_repeated_bad_pin();
 update pg_temp.venues set latitude=41.12346,longitude=-72.88888;
 if exists(select from pg_temp.venues where latitude is not null or longitude is not null or not geocode_attempted)
 then raise exception 'Rounded replay';end if;
 update pg_temp.venues set latitude=41.12348,longitude=-72.88888;
 update pg_temp.venues set latitude=41.1234567,longitude=-72.888884;
 if not exists(select from pg_temp.venues where latitude=41.12348) then raise exception 'Replacement lost';end if;
 update pg_temp.venues set address='New road';
 update pg_temp.venues set latitude=41.12346,longitude=-72.88888;
 if not exists(select from pg_temp.venues where latitude=41.12346) then raise exception 'Changed context';end if;
end $test$;
rollback;
