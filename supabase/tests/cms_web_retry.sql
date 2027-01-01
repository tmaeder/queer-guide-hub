-- Roll back this test against a seeded run.
do $$
declare x jsonb;
begin
 assert not has_function_privilege('authenticated','public.cms_web_retry_claim()','execute');
 assert not has_function_privilege('anon','public.cms_web_retry_save(jsonb)','execute');
 assert not has_table_privilege('authenticated','api_private.cms_retry_20270101','select');
 select v into x from public.cms_web_retry_claim() v limit 1;
 assert x is not null;
 assert not exists(select from public.cms_web_retry_claim() v where v->>'id'=x->>'id');
 x:=x||jsonb_build_object('t',x->>'table','reason','http_404','verdict','unavailable');
 assert public.cms_web_retry_save(jsonb_build_array(x))=1;
 assert exists(select from api_private.cms_retry_20270101 where source_id=(x->>'id')::uuid and reason='http_404');
 begin
  perform public.cms_web_retry_save(jsonb_build_array(x));
  raise exception 'Replay accepted';
 exception when raise_exception then assert sqlerrm='Stale retry batch'; end;
end$$;
do $$begin
assert (select count(*) from api_private.cms_event_links('www.test.org/x hello test.com email@test.org https://abc.org/events/123'))=3;
assert (select count(*) from public.cms_web_claim())>0;
assert (select count(*) from public.cms_web_retry_claim())>0;
end$$;
