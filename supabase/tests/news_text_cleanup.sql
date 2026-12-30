-- Full-schema integration test. Run on an isolated migrated DB containing at
-- least one news article. All row changes and test snapshots are rolled back.
begin;
set local role service_role;
do $$
declare a record; expected_text jsonb; cleaned jsonb; patch jsonb; n integer;
begin
  select id,title,content,excerpt,author into a from public.news_articles order by id limit 1;
  if not found then raise exception 'Seed one news article before running this test'; end if;
  expected_text := jsonb_build_object('title',a.title,'content',a.content,'excerpt',a.excerpt,'author',a.author);
  cleaned := expected_text || jsonb_build_object('content','Original words.');
  patch := jsonb_build_array(jsonb_build_object('id',a.id,'expected',expected_text,'cleaned',cleaned,'issues','[]'::jsonb));
  n := public.news_apply_text_cleanup(patch,'test:news-text-cleanup');
  assert n=1, 'Cleanup must update the expected record';
  assert exists(select 1 from api_private.news_text_cleanup_backups where article_id=a.id and version='test:news-text-cleanup' and original=expected_text), 'Original text must be snapshotted';
  n := public.news_apply_text_cleanup(patch,'test:news-text-cleanup');
  assert n=0, 'A stale patch must never overwrite later text';
  update public.news_articles set content='<p>Source wording.</p>',quality_status='passed',seo_indexable=true where id=a.id;
  assert exists(select 1 from public.news_articles where id=a.id and quality_status='review' and seo_indexable=false and needs_attention and 'text_hygiene'=any(auto_publish_blocked_reasons)), 'Alternate writers must pass the database guard';
  assert not has_function_privilege('anon','public.news_apply_text_cleanup(jsonb,text)','execute'), 'Anonymous callers cannot repair';
  assert not has_function_privilege('authenticated','public.news_apply_text_cleanup(jsonb,text)','execute'), 'Normal users cannot repair';
  assert not has_table_privilege('anon','api_private.news_text_cleanup_backups','select'), 'Backups must remain private';
end $$;
rollback;
