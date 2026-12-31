-- Only the reviewed city identity, coordinates and both polygon results match.
-- Append to the existing catalogue without replacing unrelated decisions.
do $patch$
declare
 src text:=pg_get_functiondef('api_private.verified_city_boundary(text,text)'::regprocedure);
 anchor constant text:='select from (values';
 additions constant text:=$rows$
   ('Lomas del Mirador', '101a82710ee1c12c3ac213918513a369', 'Argentina Georef 060427 La Matanza'),
   ('Villa Fiorito', 'f0bf49c9820a00326e9a91a7599aef31', 'Argentina Georef 060490 Lomas de Zamora'),$rows$;
begin
 if array_length(string_to_array(src,anchor),1)<>2 or position(additions in src)>0 then
  raise exception 'Unexpected boundary catalogue';
 end if;
 execute replace(src,anchor,anchor||additions);
end $patch$;

-- Historical parents after CL laws 20174/20175, PA law 119 and EC's 2007 split.
-- Only the legacy provider's city-centre placeholders qualify.
create function api_private.normalize_legacy_region()
returns trigger language plpgsql security invoker set search_path='' as $fn$
declare current_region text;
begin
 if new.data_source is distinct from 'gays-cruising' or new.safety_gated is not true
    or new.gated_location_private is not true or new.duplicate_of_id is not null
    or new.city_raw is not null or new.address is not null or new.postal_code is not null
    or new.city_id is null or new.country_id is null then return new; end if;
 select c.region_name into current_region from public.cities c
 where c.id=new.city_id and c.country_id=new.country_id and c.name=new.city
  and c.latitude=new.latitude and c.longitude=new.longitude
  and c.shell_status='real' and c.duplicate_of_id is null
  and ((c.region_code='CL-AP' and c.name='Arica' and new.state='Tarapacá')
    or (c.region_code='CL-LR' and c.name in ('Futrono','La Unión','Río Bueno','Valdivia') and new.state='Los Lagos')
    or (c.region_code='PA-10' and c.name in ('Chame','La Chorrera','Nuevo Arraiján') and new.state='Panamá')
    or (c.region_code='EC-SD' and c.name='Santo Domingo de los Tsachilas' and new.state='Pichincha'))
  and not exists(select from public.cities other where other.country_id=c.country_id
   and other.name=c.name and other.id<>c.id and other.duplicate_of_id is null);
 if current_region is not null then new.state:=current_region;end if;
 return new;
end $fn$;
revoke all on function api_private.normalize_legacy_region() from public,anon,authenticated;
create trigger normalize_legacy_region before insert or update of state on public.venues
 for each row when (current_user='service_role' and new.data_source='gays-cruising'
  and new.state in ('Tarapacá','Los Lagos','Panamá','Pichincha'))
 execute function api_private.normalize_legacy_region();
