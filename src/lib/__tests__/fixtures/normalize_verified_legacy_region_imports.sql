begin;
create temp table cities on commit drop as select gen_random_uuid() id,gen_random_uuid() country_id,
 'Arica' name,1::numeric latitude,2::numeric longitude,'CL-AP' region_code,'Arica and Parinacota Region' region_name,
 'real' shell_status,null::uuid duplicate_of_id;
create temp table venues on commit drop as select id city_id,country_id,name city,latitude,longitude,
 'Tarapacá' state,'gays-cruising' data_source,true safety_gated,true gated_location_private,duplicate_of_id,
 null::text address,null::text city_raw,null::text postal_code from pg_temp.cities;
do $test$
begin
 execute replace(replace(pg_get_functiondef('api_private.normalize_legacy_region()'::regprocedure),
  'api_private.normalize_legacy_region','pg_temp.normalize_legacy_region'),'public.cities','pg_temp.cities');
 create trigger test_region before update on pg_temp.venues for each row execute function pg_temp.normalize_legacy_region();
 update pg_temp.venues set state='Tarapacá';
 if (select state from pg_temp.venues) is distinct from 'Arica and Parinacota Region' then raise exception 'Stale parent';end if;
 update pg_temp.venues set state='Tarapacá',latitude=3;
 if (select state from pg_temp.venues)<>'Tarapacá' then raise exception 'Non-centre';end if;
 update pg_temp.venues set latitude=1,address='independent evidence';
 if (select state from pg_temp.venues)<>'Tarapacá' then raise exception 'Address';end if;
 update pg_temp.venues set address=null,data_source='other';
 if (select state from pg_temp.venues)<>'Tarapacá' then raise exception 'Provider';end if;
 insert into pg_temp.cities select gen_random_uuid(),country_id,name,latitude,longitude,region_code,region_name,shell_status,duplicate_of_id from pg_temp.cities;
 update pg_temp.venues set data_source='gays-cruising';
 if (select state from pg_temp.venues)<>'Tarapacá' then raise exception 'Ambiguity';end if;
 if api_private.verified_city_boundary('Villa Fiorito','f0bf49c9820a00326e9a91a7599aef31') is not true
 or api_private.verified_city_boundary('Villa Fiorito','changed') is not false
 or api_private.verified_city_boundary('Lomas del Mirador','101a82710ee1c12c3ac213918513a369') is not true
 then raise exception 'Boundary';end if;
end $test$;
rollback;
