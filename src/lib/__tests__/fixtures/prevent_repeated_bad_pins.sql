begin;
do $test$
declare v public.venues; a numeric; b numeric;
begin
 if has_function_privilege('anon','api_private.prevent_repeated_bad_pin()','execute')
 or has_function_privilege('authenticated','api_private.prevent_repeated_bad_pin()','execute')
 or not exists(select from pg_trigger where tgrelid='public.venues'::regclass and tgname='a00_block_repeated_bad_pin' and tgenabled='O')
 then raise exception 'Trigger or grants';end if;
 select * into strict v from public.venues where not safety_gated and not gated_location_private
  and duplicate_of_id is null and city_id is not null and postal_code is not null and address is not null limit 1;
 create temporary table pin_test as select id,name,address,city_id,country_id,state,postal_code,latitude,longitude,geocode_attempted from public.venues where id=v.id;
 create trigger pin_test_guard before update on pin_test for each row execute function api_private.prevent_repeated_bad_pin();
 insert into public.review_queue(entity_type,entity_id,review_type,status,resolved_at,details)
 values('venue',v.id,'city_link_corrected','resolved',now(),jsonb_build_object('rejected_pin',
  md5(jsonb_build_array(v.name,v.address,v.city_id,v.country_id,v.state,v.postal_code,35::float8,-100::float8)::text)));
 update pin_test set latitude=35,longitude=-100 returning latitude,longitude into a,b;
 if a is not null or b is not null then raise exception 'Repeat accepted';end if;
 update pin_test set latitude=35.001,longitude=-100 returning latitude,longitude into a,b;
 if a is distinct from 35.001 or b is distinct from -100 then raise exception 'New point lost';end if;
 update pin_test set address=address||' changed',latitude=35,longitude=-100 returning latitude,longitude into a,b;
 if a is distinct from 35 or b is distinct from -100 then raise exception 'Address change ignored';end if;
end $test$;
rollback;
