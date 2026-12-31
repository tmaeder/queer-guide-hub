begin;
-- Exercise the installed trigger on an isolated copy, without updating a live venue.
create temp table pin_test on commit drop as
 select v.*, (r.details->>'previous_latitude')::float8 bad_y,
 (r.details->>'previous_longitude')::float8 bad_x
 from public.review_queue r join public.venues v on v.id=r.entity_id
 where r.details ? 'rejected_pin' and v.postal_code is null
 and v.latitude is null and v.longitude is null and not v.safety_gated and not v.gated_location_private
 and r.details->>'rejected_pin'=md5(jsonb_build_array(v.name,v.address,v.city_id,v.country_id,
 v.state,v.postal_code,(r.details->>'previous_latitude')::float8,(r.details->>'previous_longitude')::float8)::text)
 limit 1;
do $install$
begin
 execute replace(pg_get_triggerdef((select oid from pg_trigger where tgrelid='public.venues'::regclass
 and tgname='a00_block_repeated_bad_pin')),' ON public.venues ',' ON pg_temp.pin_test ');
end $install$;
grant select,update on pin_test to service_role;
set local role service_role;
do $test$
begin
 update pg_temp.pin_test set latitude=bad_y,longitude=bad_x;
 if not found or exists(select from pg_temp.pin_test where latitude is not null or longitude is not null)
 then raise exception 'Rejected pin replayed or fixture missing';end if;
 update pg_temp.pin_test set latitude=bad_y+0.01,longitude=bad_x;
 if exists(select from pg_temp.pin_test where latitude is null or longitude is null)
 then raise exception 'New point blocked';end if;
 update pg_temp.pin_test set latitude=bad_y,longitude=bad_x;
 if exists(select from pg_temp.pin_test where latitude is null or longitude is null
   or abs(latitude-(bad_y+0.01))>0.000001 or abs(longitude-bad_x)>0.000001)
 then raise exception 'Rejected replay replaced corrected point';end if;
 update pg_temp.pin_test set latitude=bad_y+0.02, longitude=bad_x;
 if exists(select from pg_temp.pin_test where latitude is null or abs(latitude-(bad_y+0.02))>0.000001)
 then raise exception 'Further correction blocked';end if;
 update pg_temp.pin_test set latitude=null,longitude=null;
 update pg_temp.pin_test set postal_code='12345',latitude=bad_y,longitude=bad_x;
 if exists(select from pg_temp.pin_test where latitude is null or longitude is null)
 then raise exception 'Changed address blocked';end if;
end $test$;
rollback;
