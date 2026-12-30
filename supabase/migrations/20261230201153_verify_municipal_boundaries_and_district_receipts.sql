-- Only the reviewed city identity, coordinates and both polygon results match.
-- Append to the existing catalogue without replacing unrelated decisions.
do $patch$
declare
 src text:=pg_get_functiondef('api_private.verified_city_boundary(text,text)'::regprocedure);
 anchor constant text:='select from (values';
 additions constant text:=$rows$
   ('Panguipulli', '9de13693853c2457e602a9493d42532b', 'BCN Chile comuna 14108 Los Rios'),
   ('Pelileo', '8aeb331a097fc957e3d9f9fc7d583c26', 'Gobierno Provincial de Tungurahua / GeoNames 3653287'),
   ('Lambaré', '57717337a7db2795fc5913ed969efd47', 'Paraguay municipio de Lambare / GeoNames 3437863'),$rows$;
begin
 if array_length(string_to_array(src,anchor),1)<>2 or position(additions in src)>0 then
  raise exception 'Unexpected boundary catalogue';
 end if;
 execute replace(src,anchor,anchor||additions);
end $patch$;

-- Apply the same evidence checks to ONE and Buenos Aires city boundaries.
do $update$
declare
 src text:=pg_get_functiondef('api_private.keep_verified_import_region()'::regprocedure);
 anchor constant text:=$old$in ('district_igac_287','gisco_lau_287')$old$;
begin
 if array_length(string_to_array(src,anchor),1)<>2 then raise exception 'Unexpected receipt guard';end if;
 execute replace(src,anchor,$new$in ('district_igac_287','gisco_lau_287','verified_district_267')$new$);
end $update$;
