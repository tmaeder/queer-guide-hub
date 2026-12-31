-- Run in a transaction and roll back.
do $$
declare t text; p int; v jsonb:='{"description":"Queer community programme with local LGBTQ artists, talks and workshops","review_status":"approved","website":"https://example.org","lgbti_relevance_score":0.9,"quality_status":"passed","festival_type":"pride","listed":true,"data_source":"museum","needs_review":false,"last_verified_at":"2026-12-01"}';
begin
 foreach t in array array['events','festivals','guides','cms_landmarks','milestones','personalities','unified_tags','marketplace_listings','news_articles','organizations'] loop
   select points into p from api_private.score_relevance(t,'{"title":"Pride","website":"https://example.org"}');
   assert p<80,t;
 end loop;
 foreach t in array array['events','festivals','guides','cms_landmarks','marketplace_listings','news_articles'] loop
   select points into p from api_private.score_relevance(t,v);
   assert p>=80,t;
 end loop;
 assert (select points<80 from api_private.score_relevance('personalities',v));
 assert (select points>=80 from api_private.score_relevance('personalities',v||'{"lgbti_connection":"activist","lgbti_connection_source":"https://example.org","lgbti_details":"Public advocacy documented by the organisation"}'::jsonb));
 assert (select points>=80 from api_private.score_relevance('milestones',v||'{"quality_status":"ready","sources":[{"url":"https://example.org"}]}'::jsonb));
 assert (select points>=80 from api_private.score_relevance('unified_tags','{"status":"active","human_reviewed":true,"source_review_status":"not_required","publication_role":"utility"}'));
 assert (select points<40 from api_private.score_relevance('marketplace_listings',v||'{"overview_exclusion_reasons":["spam"]}'::jsonb));
 assert (select points<80 from api_private.score_relevance('events',v-'lgbti_relevance_score'));
 assert not has_table_privilege('anon','public.cms_relevance','select');
 assert not has_function_privilege('authenticated','api_private.refresh_relevance(int)','execute');
end $$;
do $$
declare t text;
begin
 foreach t in array array['events','festivals','guides','cms_landmarks','milestones','personalities','unified_tags','marketplace_listings','news_articles','organizations'] loop
   execute format('insert into api_private.cms_relevance(source_table,source_id) select %L,id from public.%I limit 2 on conflict do nothing',t,t);
 end loop;
 perform api_private.refresh_relevance(20);
 assert (select count(distinct source_table)=10 from public.cms_relevance_inbox where score is not null);
end $$;
select api_private.seed_relevance(false);
set local role authenticated;
do $$ begin assert not exists (select from public.cms_relevance); end $$;
reset role;
