begin;
do $test$
declare p jsonb:='{"postal_code":"44484","locality":"Warren","region":"US-OH","geonames_id":5175865}';
 a text:='8720 East Market Street, Warren, OH 44484';
begin
 if has_function_privilege('anon','api_private.explicit_us_locality(text,text,text,text,jsonb)','execute')
 or has_function_privilege('authenticated','api_private.explicit_us_locality(text,text,text,text,jsonb)','execute')
 or position('api_private.explicit_us_locality(' in pg_get_functiondef('api_private.reconcile_city_links()'::regprocedure))=0
 then raise exception 'Integration or grants';end if;
 if api_private.explicit_us_locality('Warren','US-OH','44484',lower(a)||', USA',p) is not true
 or api_private.explicit_us_locality('Warren','US-OH','44484',replace(a,'Warren,','Warren'),p) is not true
 or api_private.explicit_us_locality('Warren','US-OH','44484',a||', Canada',p)
 or api_private.explicit_us_locality('Warren','US-OH','44484',replace(a,'OH','MI'),p)
 or api_private.explicit_us_locality('Warren','US-OH','44484',replace(a,'Warren','West Warren'),p)
 or api_private.explicit_us_locality('Warren','US-OH','44484',a,p-'geonames_id')
 or api_private.explicit_us_locality('Warren','US-OH','44485',a,p)
 or api_private.explicit_us_locality('Warren','US-MI','44484',a,p)
 or api_private.explicit_us_locality('Warren','US-OH','44484',a,null) is true
 then raise exception 'US settlement validation';end if;
end $test$;
rollback;
