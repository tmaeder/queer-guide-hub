begin;
do $test$
declare c public.cities; r record; ref public.cities;
begin
 select * into strict c from public.cities where name='Burlington' and region_code='US-VT' and duplicate_of_id is null;
 select * into strict r from public.city_region_pick(array[c.id],'US-IA',c.latitude,c.longitude);
 if r.city_id is not null or r.outcome<>'ambiguous' then raise exception 'Conflicting center accepted';end if;
 select * into strict r from public.city_region_pick(array[c.id],'US-VT',c.latitude,c.longitude);
 if r.city_id is distinct from c.id then raise exception 'Matching state failed';end if;
 select * into strict r from public.city_region_pick(array[c.id],null,c.latitude,c.longitude);
 if r.city_id is distinct from c.id then raise exception 'Uncontested center failed';end if;
 select * into strict r from public.city_region_pick(array[c.id],'US-IA',c.latitude+0.01,c.longitude);
 if r.city_id is distinct from c.id then raise exception 'Independent point changed';end if;
 select * into strict ref from public.cities where field_provenance#>>'{city_place_audit,status}'='reference_only'
 and latitude is not null and longitude is not null and duplicate_of_id is null limit 1;
 select * into strict r from public.city_region_pick(array[ref.id],ref.region_code,ref.latitude+0.001,ref.longitude);
 if r.city_id is not null or r.outcome<>'ambiguous' then raise exception 'Reference area accepted';end if;
end $test$;
rollback;
