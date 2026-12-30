begin;
do $test$
declare
 proof jsonb:='{"postal_code":"15366","locality":"Neuenhagen bei Berlin","boundary":"DE_12064336","geonames_id":2865716}';
begin
 if has_function_privilege('anon','api_private.verified_postal_locality(text,text,text,jsonb)','execute')
 or has_function_privilege('authenticated','api_private.verified_postal_locality(text,text,text,jsonb)','execute')
 or position('api_private.verified_postal_locality(' in pg_get_functiondef('api_private.reconcile_city_links()'::regprocedure))=0
 then raise exception 'Integration or grants'; end if;
 if api_private.verified_postal_locality('Neuenhagen bei Berlin','15366','Street 9, 15366 Neuenhagen bei Berlin',proof) is not true
 or api_private.verified_postal_locality('Neuenhagen bei Berlin','15366','Neuenhagen bei Berlin West',proof)
 or api_private.verified_postal_locality('Berlin','15366','Berlin',proof)
 or api_private.verified_postal_locality('Neuenhagen bei Berlin','15365','Neuenhagen bei Berlin',proof)
 or api_private.verified_postal_locality('Neuenhagen bei Berlin','15366','Neuenhagen bei Berlin',proof-'boundary') is true
 or api_private.verified_postal_locality('Neuenhagen bei Berlin','15366','Neuenhagen bei Berlin',null) is true
 then raise exception 'Locality validation'; end if;
end $test$;
rollback;
