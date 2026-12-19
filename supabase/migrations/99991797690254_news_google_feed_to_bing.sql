-- "Google News LGBT Rights" stored every article with a news.google.com
-- redirect as its link (2,408 articles, 648 indexable, still growing daily),
-- never the publisher's page. Google's redirect ids have been opaque since
-- 2024, so the publisher URL cannot be recovered from the feed, and
-- source-rss-news now drops such items (publisher-url.ts). The same query on
-- Bing News RSS carries the publisher URL inside each apiclick link, which the
-- importer unwraps, so the source moves to Bing rather than going silent.

update public.news_sources
   set url = 'https://www.bing.com/news/search?q=lgbt+rights&format=rss&setlang=en-US&cc=us',
       name = 'Bing News LGBT Rights',
       last_error = null,
       consecutive_empty_fetches = 0
 where url = 'https://news.google.com/rss/search?q=lgbt+rights+when:7d&hl=en-US&gl=US&ceid=US:en';

do $verify$
begin
  if exists (select 1 from public.news_sources where is_active and url ilike '%news.google.com%') then
    raise exception 'P1 failed: an active news source still reads a Google News feed';
  end if;
end $verify$;
