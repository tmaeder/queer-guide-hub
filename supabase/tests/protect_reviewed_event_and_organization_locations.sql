-- Run against a populated directory with opted-in correction receipts.
begin;
create temp table event_test on commit drop as
 select v.*, (r.details->>'previous_latitude')::float8 y,(r.details->>'previous_longitude')::float8 x
 from public.events v join public.review_queue r on r.entity_id=v.id
 where r.entity_type='event' and r.details ? 'rejected_location_v1'
 and r.status='resolved' and v.duplicate_of_id is null and not v.safety_gated and not v.gated_location_private
 and r.details->'rejected_location_v1'=jsonb_build_array(
  v.title,v.address,v.city_id,v.country_id,v.state,v.postal_code,
  v.venue_id,extract(epoch from v.start_date),(r.details->>'previous_latitude')::float8,(r.details->>'previous_longitude')::float8);
update pg_temp.event_test set latitude=null,longitude=null;
do $install$
begin
 execute replace(pg_get_triggerdef((select oid from pg_trigger where tgrelid='public.events'::regclass
 and tgname='a00_keep_reviewed_location')),' ON public.events ',' ON pg_temp.event_test ');
end $install$;
grant select,update on event_test to service_role;
set local role service_role;
do $test$
begin
 update pg_temp.event_test set latitude=y,longitude=x;
 if not found or exists(select from pg_temp.event_test where latitude is not null or longitude is not null)
 then raise exception 'Replay allowed or fixture missing';end if;
 update pg_temp.event_test set latitude=y+0.01,longitude=x;
 update pg_temp.event_test set latitude=y,longitude=x;
 if exists(select from pg_temp.event_test where latitude is null or abs(latitude-y-0.01)>0.000001)
 then raise exception 'New point lost';end if;
 update pg_temp.event_test set address='New address';
 update pg_temp.event_test set latitude=y,longitude=x;
 if exists(select from pg_temp.event_test where latitude is null or abs(latitude-y)>0.000001)
 then raise exception 'Changed address blocked';end if;
end $test$;
reset role;
create temp table organization_test on commit drop as
 select v.*, (r.details->>'previous_latitude')::float8 y,(r.details->>'previous_longitude')::float8 x
 from public.organizations v join public.review_queue r on r.entity_id=v.id
 where r.entity_type='organization' and r.details ? 'rejected_location_v1'
 and r.status='resolved' and v.duplicate_of_id is null and not v.safety_gated and not v.gated_location_private
 and r.details->'rejected_location_v1'=jsonb_build_array(
  v.name,v.address,v.city_id,v.country_id,v.state,v.postal_code,
  v.primary_venue_id,null,(r.details->>'previous_latitude')::float8,(r.details->>'previous_longitude')::float8);
update pg_temp.organization_test set latitude=null,longitude=null;
do $install$
begin
 execute replace(pg_get_triggerdef((select oid from pg_trigger where tgrelid='public.organizations'::regclass
 and tgname='a00_keep_reviewed_location')),' ON public.organizations ',' ON pg_temp.organization_test ');
end $install$;
grant select,update on organization_test to service_role;
set local role service_role;
do $test$
begin
 update pg_temp.organization_test set latitude=y,longitude=x;
 if not found or exists(select from pg_temp.organization_test where latitude is not null or longitude is not null)
 then raise exception 'Replay allowed or fixture missing';end if;
 update pg_temp.organization_test set latitude=y+0.01,longitude=x;
 update pg_temp.organization_test set latitude=y,longitude=x;
 if exists(select from pg_temp.organization_test where latitude is null or abs(latitude-y-0.01)>0.000001)
 then raise exception 'New point lost';end if;
 update pg_temp.organization_test set address='New address';
 update pg_temp.organization_test set latitude=y,longitude=x;
 if exists(select from pg_temp.organization_test where latitude is null or abs(latitude-y)>0.000001)
 then raise exception 'Changed address blocked';end if;
end $test$;
reset role;
rollback;
