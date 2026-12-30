begin;
do $test$
declare r record;
begin
 for r in select * from (values
   ('Bagrationovsk', '0eb605586b2f7742d82aaaa2a8348243', 'GeoNames 579760 RU-KGD'),
   ('El Casar', '09396e9a278877f6798bbc3c9f08b7d8', 'IGN municipio 34081919071 ES-GU'),
   ('Florida', '6ed54ae2e641828d2c057b454d5b6413', 'Argentina Georef 060861 Buenos Aires'),
   ('Grenville', 'aa446d2a8a6b8952fc18b93c443e728b', 'Commission de toponymie Québec 76055'),
   ('Naypyidaw', '3f1c3405fe2c19b2ff104d9a35254a30', 'MIMU270v10 Nay Pyi Taw Union Territory / GeoNames 6611854'),
   ('Szczutowo', '57f9da4e634b38d0077ad22d0d4e2bdb', 'SIMC 0578584 powiat sierpecki'),
   ('Doboj', 'c4a074bb708b702d2961cc98f5c747af', 'prior receipt')
 ) as v(label,proof,authority) loop
  if api_private.verified_city_boundary(r.label,r.proof) is not true
   or api_private.verified_city_boundary(r.label||' 2',r.proof) is not false
   or api_private.verified_city_boundary(r.label,md5(r.proof)) is not false then
   raise exception 'Boundary mismatch %',r.label;
  end if;
 end loop;
 if has_function_privilege('anon','api_private.verified_city_boundary(text,text)','execute')
 or has_function_privilege('authenticated','api_private.verified_city_boundary(text,text)','execute')
 then raise exception 'Client access';end if;
end $test$;
rollback;
