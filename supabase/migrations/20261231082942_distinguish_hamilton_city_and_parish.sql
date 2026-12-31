-- Bermuda Census District Maps (CH), GeoNames BM admin1 02 and 03.
-- Bare Hamilton is ambiguous. Keep the parish references on HA.
update public.geo_subdivisions set name='Hamilton Parish',subdivision_type='parish',
 aliases=array['Hamilton'],name_keys=array['hamilton parish','hamilton'],
 core_keys=array['hamilton parish','hamilton']
where country_code='BM' and code='BM-HA' and fips_code='02' and wikidata_qid='Q289876';

insert into public.geo_subdivisions
(code,country_code,name,subdivision_type,fips_code,wikidata_qid,latitude,longitude,aliases,name_keys,core_keys)
values ('BM-HC','BM','Hamilton City','municipality','03','Q30985',32.2944433,-64.7833228,
 array['City of Hamilton','Hamilton'],array['hamilton city','city of hamilton','hamilton'],
 array['hamilton city','city of hamilton','hamilton']);

update public.country_subdivisions set name='Hamilton Parish',type='parish',source='GeoNames'
where code='BM-HA' and country_id=(select id from public.countries where code='BM');
insert into public.country_subdivisions(country_id,code,name,type,source)
select id,'BM-HC','Hamilton City','municipality','GeoNames' from public.countries where code='BM';

update public.cities set region_code='BM-HC',region_name='Hamilton City',updated_at=now()
where id='32e64568-4c5a-43e3-bb50-2ee7bcd27f7e' and name='City of Hamilton'
 and country_id=(select id from public.countries where code='BM') and region_code='BM-HA'
 and latitude=32.2944433 and longitude=-64.7833228 and duplicate_of_id is null;

-- Pembroke surrounds the municipality in the coarse boundary layer.
do $patch$
declare
 src text:=pg_get_functiondef('api_private.verified_city_boundary(text,text)'::regprocedure);
 anchor constant text:='select from (values';
 addition constant text:=$row$
   ('City of Hamilton','1c40e5705b7332c2b73163a5e6efbb78','Bermuda Census CH / GeoNames BM.03'),$row$;
begin
 if array_length(string_to_array(src,anchor),1)<>2 or position(addition in src)>0 then
  raise exception 'Unexpected boundary catalogue';
 end if;
 execute replace(src,anchor,anchor||addition);
end $patch$;
