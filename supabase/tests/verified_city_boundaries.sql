begin;
do $test$
declare
 proof text:='c4a074bb708b702d2961cc98f5c747af';
begin
 if has_function_privilege('anon','api_private.verified_city_boundary(text,text)','execute')
  or has_function_privilege('authenticated','api_private.verified_city_boundary(text,text)','execute')
  or position('api_private.verified_city_boundary(c.name,' in pg_get_functiondef('api_private.city_link_conflicts()'::regprocedure))=0
  then raise exception 'Permissions or integration failed'; end if;
 if api_private.verified_city_boundary('Doboj',proof) is not true
  or api_private.verified_city_boundary('Different city',proof)
  or api_private.verified_city_boundary('Doboj',md5(proof))
  or api_private.verified_city_boundary('Doboj',null) is true
  then raise exception 'Boundary proof failed'; end if;
end $test$;
rollback;
