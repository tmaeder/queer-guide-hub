-- Transactional test with no outbound requests. Always roll back.
do $$
declare t text; v jsonb; j jsonb; n int;
begin
 assert (api_private.web_input('personalities','{"visibility":"private"}')->>'skip')='protected';
 assert (api_private.web_input('personalities','{"visibility":"draft"}')->>'skip')='protected';
 assert (api_private.web_input('events','{"is_public":false}')->>'skip')='protected';
 assert (api_private.web_input('events','{"safety_gated":true}')->>'skip')='protected';
 assert not has_function_privilege('authenticated','api_private.web_input(text,jsonb)','execute');
 assert not has_function_privilege('authenticated','public.cms_web_claim()','execute');
 foreach t in array array['events','festivals','cms_landmarks','guides','organizations','personalities','news_articles','unified_tags'] loop
   execute format('select api_private.web_input($1,to_jsonb(x)) from public.%I x join api_private.cms_relevance a on a.source_id=x.id and a.source_table=$1 where a.web_verdict=''missing'' limit 1',t) into v using t;
   if v is not null then assert v ? 'skip' or v ? 'discover' or v ? 'links',t; end if;
 end loop;
 v:=api_private.web_input('events','{"is_public":true,"review_status":"approved","event_type":"tour","title":"Sample Tour","enrichment_status":{"listing_url_removed":{"website":"https://example.org/visit"}}}');
 assert v->>'kind'='tour' and v->'links'->>0='https://example.org/visit';
 insert into api_private.cms_relevance(source_table,source_id,score,web_input,web_revision,web_due)
   values('events',gen_random_uuid(),55,v,now(),now()-interval '100 days');
 select count(*),count(distinct value->>'id') into n,t from public.cms_web_claim() value;
 assert n=32 and n=t::int;
 select jsonb_build_object('id',source_id,'lease',web_lease,'t',source_table,'verdict','missing')
   into j from api_private.cms_relevance where web_input=v and web_lease is not null;
 assert j is not null;
 assert public.cms_web_save(jsonb_build_array(j))=1;
 assert public.cms_web_save(jsonb_build_array(j))=0;
end $$;
