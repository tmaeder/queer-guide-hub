-- City news: let the city_ids GIN index serve anon readers.
--
-- The city page reads news_articles with `city_ids && '{<city>}'`. Under RLS
-- the planner will not use idx_news_articles_city_ids_gin for that condition
-- (array overlap is not leakproof, so it cannot run ahead of the policy), and
-- the query seq-scanned ~70k articles: 3,153 ms for Berlin as anon against
-- 0.56 ms without RLS. Anon requests time out at 3 s, so the page's news
-- block returned 500.
--
-- news_article_ids_for_cities() returns only the ids of articles the public
-- policy already shows (published_at is not null, archived_at is null), not
-- merged away, newest first, capped at 200 (the list fetch's own cap). The
-- client then reads the rows with `id in (...)`, which goes through RLS as
-- before; the definer function exposes ids of public rows and nothing else.

create or replace function public.news_article_ids_for_cities(p_city_ids uuid[], p_limit integer default 200)
returns table (id uuid)
language sql
stable
security definer
set search_path to ''
as $function$
  select n.id
    from public.news_articles n
   where n.city_ids && p_city_ids
     and n.published_at is not null
     and n.archived_at is null
     and n.duplicate_of_id is null
   order by n.published_at desc
   limit least(greatest(coalesce(p_limit, 200), 1), 200)
$function$;

revoke all on function public.news_article_ids_for_cities(uuid[], integer) from public;
grant execute on function public.news_article_ids_for_cities(uuid[], integer) to anon, authenticated, service_role;
