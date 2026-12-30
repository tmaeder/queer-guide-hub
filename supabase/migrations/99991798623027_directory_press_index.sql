-- Private, bounded search index. Keep only lexemes and article IDs.
create table api_private.directory_press (
 article_id uuid primary key, revision timestamptz, terms tsvector not null
);

revoke all on api_private.directory_press from public,anon,authenticated;

create index directory_press_terms on api_private.directory_press using gin(terms);

create or replace function api_private.directory_index_press() returns integer
language plpgsql security invoker set search_path='' as $$
declare saved integer;
begin
 if not pg_try_advisory_xact_lock(hashtext('directory_index_press')) then return 0;end if;
 delete from api_private.directory_press p where not exists(
   select from public.news_articles a where a.id=p.article_id and a.quality_status='passed'
    and not coalesce(a.is_premium,false) and a.duplicate_of_id is null and a.archived_at is null
    and a.published_at between now()-interval '365 days' and now() and a.url like 'https://%');
 with fresh as materialized (
  select a.id,a.updated_at from public.news_articles a left join api_private.directory_press p on p.article_id=a.id
  where a.published_at between now()-interval '365 days' and now()
    and a.quality_status='passed' and not coalesce(a.is_premium,false)
    and a.duplicate_of_id is null and a.archived_at is null and a.url like 'https://%'
    and (p.article_id is null or p.revision is distinct from a.updated_at)
  order by a.published_at desc limit 500
 )
 insert into api_private.directory_press(article_id,revision,terms)
 select f.id,f.updated_at,to_tsvector('simple',left(a.title,500)||' '||left(coalesce(a.excerpt,''),800)||' '||
  left(coalesce(a.content,''),5000)) from fresh f join public.news_articles a on a.id=f.id
 on conflict(article_id) do update set revision=excluded.revision,terms=excluded.terms;
 get diagnostics saved=row_count;
 if saved<500 and exists(select from cron.job where jobname='directory-press-index' and schedule='6 seconds') then
   perform cron.schedule('directory-press-index','17 * * * *','select api_private.directory_index_press()');
 end if;
 return saved;
end $$;

revoke all on function api_private.directory_index_press() from public,anon,authenticated;

select cron.schedule('directory-press-index','6 seconds','select api_private.directory_index_press()');
