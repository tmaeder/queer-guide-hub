-- Transactional regression. Run after the migration, roll back all writes.
do $$
declare t text; x jsonb; n int;
begin
 assert not has_function_privilege('authenticated','public.cms_web_claim()','execute');
 assert not has_function_privilege('anon','public.cms_web_save(jsonb)','execute');
 assert not has_column_privilege('authenticated','api_private.cms_relevance','web_input','select');
 assert api_private.web_input('guides','{"safety_gated":true}') ->>'skip'='protected';
 foreach t in array array['events','festivals','cms_landmarks','guides','organizations','personalities',
    'marketplace_listings','news_articles','unified_tags','milestones'] loop
  execute format('select api_private.web_input($1,to_jsonb(x)) from public.%I x limit 1',t) into x using t;
  assert x is not null,t;
 end loop;
 perform api_private.stage_web_relevance(50);
 select v into x from public.cms_web_claim() v limit 1;
 assert x is not null;
 x:=x||jsonb_build_object('t',x->>'table','url','https://example.org/','verdict','confirmed','excerpt','A reviewed LGBTQ community event');
 n:=public.cms_web_save(jsonb_build_array(x));
 assert n=1;
 assert public.cms_web_save(jsonb_build_array(x))=0;
 assert exists(select from public.cms_relevance_inbox where source_table=x->>'table' and source_id=(x->>'id')::uuid and web_status='confirmed');
end $$;
set local role authenticated;
do $$ begin assert not exists(select from public.cms_relevance); end $$;
reset role;
