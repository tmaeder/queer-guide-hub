begin;
do $test$
declare e record; y numeric; x numeric; n integer:=0;
begin
 if has_function_privilege('anon','api_private.discard_event_country_pin()','execute')
 or has_function_privilege('authenticated','api_private.discard_event_country_pin()','execute')
 or not exists(select from pg_trigger where tgrelid='public.events'::regclass and tgname='trg_events_country_pin' and tgenabled='O')
 then raise exception 'Trigger or grants';end if;
 create temporary table pin_fixture as select city_id,country_id,city,state,latitude,longitude from public.events with no data;
 create trigger verify_pin before insert on pin_fixture for each row execute function api_private.discard_event_country_pin();
 for e in select id,country_id,name,region_name,case region_code when 'AU-VIC' then -25.274398 else 51.165691 end lat,
 case region_code when 'AU-VIC' then 133.775136 else 10.451526 end lng
 from cities where (name,region_code) in (('Eltham','AU-VIC'),('Recklinghausen','DE-NW')) and shell_status='real' and duplicate_of_id is null loop
 n:=n+1;
 insert into pin_fixture values(e.id,e.country_id,e.name,e.region_name,e.lat,e.lng) returning latitude,longitude into y,x;
 if y is not null or x is not null then raise exception 'Default retained';end if;
 insert into pin_fixture values(e.id,e.country_id,e.name,e.region_name,e.lat+1,e.lng) returning latitude,longitude into y,x;
 if y is distinct from e.lat+1 or x is distinct from e.lng then raise exception 'Non-default changed';end if;
 insert into pin_fixture values(e.id,e.country_id,'Different',e.region_name,e.lat,e.lng) returning latitude,longitude into y,x;
 if y is distinct from e.lat or x is distinct from e.lng then raise exception 'Ambiguous point changed';end if;
 end loop;
 if n<>2 then raise exception 'Expected two cities';end if;
end $test$;
rollback;
