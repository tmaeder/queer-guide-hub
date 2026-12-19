-- News articles stored with an aggregator page as their link instead of the
-- publisher's article are hidden from Google and from site search. Their
-- publisher URL was never stored, so they cannot be repaired: 2,877 rows
-- (2,408 Google News redirects, 469 headtopics re-hosts), 794 indexable and
-- 1,464 in search_documents on 2026-12-19. New ones are no longer created:
-- source-rss-news drops them (publisher-url.ts, same host list as below).
--
-- seo_indexable is held false by a trigger, because the nightly news quality
-- job sets seo_indexable=true on articles that pass its gate and would undo a
-- one-off update. Articles stay readable on the site; only indexing changes.

create or replace function public.news_url_is_aggregator(p_url text)
returns boolean
language sql
immutable
parallel safe
as $$
  select coalesce(p_url ~* '^https?://([a-z0-9-]+\.)*(news\.google\.com|headtopics\.com|msn\.com)([:/?#]|$)', false)
$$;

create or replace function public.news_articles_aggregator_noindex()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.seo_indexable is distinct from false and public.news_url_is_aggregator(new.url) then
    new.seo_indexable := false;
  end if;
  return new;
end;
$$;

drop trigger if exists news_articles_zz_aggregator_noindex on public.news_articles;
create trigger news_articles_zz_aggregator_noindex
  before insert or update of seo_indexable, url on public.news_articles
  for each row execute function public.news_articles_aggregator_noindex();

-- Site search: the news indexer skips them (patched in place).
do $patch$
declare
  v_sig regprocedure := 'public.search_documents_index_news(uuid)'::regprocedure;
  v_src text := pg_get_functiondef('public.search_documents_index_news(uuid)'::regprocedure);
  v_from text := 'and n.archived_at is null';
  v_to text := 'and n.archived_at is null and not public.news_url_is_aggregator(n.url)';
begin
  if position('news_url_is_aggregator' in regexp_replace(v_src, '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    if (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1 then
      raise exception '%: archived_at anchor not found exactly once', v_sig;
    end if;
    execute replace(v_src, v_from, v_to);
  end if;
end $patch$;

-- Remove them from site search through the reindex queue: the drain deletes
-- each document and re-runs the indexer, which now skips these. A direct
-- DELETE here cascades into search_embeddings and took >58 s for 1,464 rows.
insert into public.search_reindex_queue (entity_type, entity_id)
select 'news', n.id from public.news_articles n where public.news_url_is_aggregator(n.url);

-- The 794 indexable ones are switched off by run_listing_url_sweep in batches
-- (one UPDATE of all of them took >58 s through news_articles' triggers).

do $verify$
begin
  if not public.news_url_is_aggregator('https://news.google.com/rss/articles/abc?oc=5')
     or not public.news_url_is_aggregator('https://us.headtopics.com/news/x')
     or public.news_url_is_aggregator('https://www.advocate.com/news/x')
     or public.news_url_is_aggregator('https://notmsn.com/x')
     or public.news_url_is_aggregator(null) then
    raise exception 'P1 failed: news_url_is_aggregator misclassifies a URL';
  end if;
  if exists (select 1 from public.news_articles n
              where public.news_url_is_aggregator(n.url)
                and not exists (select 1 from public.search_reindex_queue q where q.entity_type = 'news' and q.entity_id = n.id)
                and exists (select 1 from public.search_documents d where d.entity_type = 'news' and d.entity_id = n.id)) then
    raise exception 'P2 failed: an aggregator-linked article is in site search and not queued for removal';
  end if;
  if position('news_url_is_aggregator' in regexp_replace(pg_get_functiondef('public.search_documents_index_news(uuid)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'P3 failed: the news search indexer does not skip aggregator links';
  end if;
end $verify$;
