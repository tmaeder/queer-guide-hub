-- Run inside a rollback against a populated queue.
do $$declare x jsonb;v text;
begin
assert not has_function_privilege('anon','public.cms_web_search_claim()','execute');
assert not has_function_privilege('authenticated','public.cms_web_search_save(jsonb)','execute');
assert not has_table_privilege('authenticated','api_private.cms_search_20270101','select');
foreach v in array array['mismatch','confirmed'] loop
 select item into x from public.cms_web_search_claim() item limit 1;
 assert x is not null and (x->>'strictDate')::boolean;
 x:=jsonb_build_object('t',x->>'table','id',x->>'id','lease',x->>'lease','url','https://example.org/test','verdict',v,'excerpt','A reviewed LGBTQ community event');
 assert public.cms_web_search_save(jsonb_build_array(x))=1;
 assert public.cms_web_search_save(jsonb_build_array(x))=0;
 assert exists(select from api_private.cms_relevance where source_id=(x->>'id')::uuid and source_table=x->>'t' and web_lease is null and (web_verdict='confirmed')=(v='confirmed'));
end loop;
end$$;
