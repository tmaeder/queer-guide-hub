-- Only the reviewed city identity, coordinates and both polygon results match.
-- Append to the existing catalogue without replacing unrelated decisions.
do $patch$
declare
 src text:=pg_get_functiondef('api_private.verified_city_boundary(text,text)'::regprocedure);
 anchor constant text:='select from (values';
 additions constant text:=$rows$
   ('Bagrationovsk', '0eb605586b2f7742d82aaaa2a8348243', 'GeoNames 579760 RU-KGD'),
   ('El Casar', '09396e9a278877f6798bbc3c9f08b7d8', 'IGN municipio 34081919071 ES-GU'),
   ('Florida', '6ed54ae2e641828d2c057b454d5b6413', 'Argentina Georef 060861 Buenos Aires'),
   ('Grenville', 'aa446d2a8a6b8952fc18b93c443e728b', 'Commission de toponymie Québec 76055'),
   ('Naypyidaw', '3f1c3405fe2c19b2ff104d9a35254a30', 'MIMU270v10 Nay Pyi Taw Union Territory / GeoNames 6611854'),
   ('Szczutowo', '57f9da4e634b38d0077ad22d0d4e2bdb', 'SIMC 0578584 powiat sierpecki'),$rows$;
begin
 if array_length(string_to_array(src,anchor),1)<>2 or position(additions in src)>0 then
  raise exception 'Unexpected boundary catalogue';
 end if;
 execute replace(src,anchor,anchor||additions);
end $patch$;
