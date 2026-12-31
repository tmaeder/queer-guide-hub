-- Run inside a rolled-back transaction against an active run with linked candidates.
do $$
declare x jsonb; n int;
begin
 assert not has_function_privilege('anon','public.cms_web_run_claim()','execute');
 assert not has_function_privilege('authenticated','public.cms_web_run_claim()','execute');
 assert not has_table_privilege('authenticated','api_private.cms_web_run_20261231','select');
 select v into x from public.cms_web_run_claim() v limit 1;
 assert x is not null and x->'links'->>0 is not null;
 assert not exists(select from public.cms_web_run_claim() v where v->>'id'=x->>'id');
 x:=x||jsonb_build_object('t',x->>'table','url','https://example.org/','verdict','unclear');
 assert public.cms_web_save(jsonb_build_array(x))=1;
 assert public.cms_web_save(jsonb_build_array(x))=0;
 assert exists(select from api_private.cms_web_run_20261231 where source_id=(x->>'id')::uuid
   and source_table=x->>'table' and web_checked_at is not null and web_verdict='unclear');
end$$;
