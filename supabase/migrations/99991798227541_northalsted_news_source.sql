-- Northalsted Business Alliance news (northalsted.com/news/) as a news source.
--
-- WordPress custom post type "news": 28 posts on 2026-12-25, 2017-03 to
-- 2026-12, about the Boystown neighbourhood (holiday guides, Market Days
-- recaps, community resources). Its RSS feed /news/feed/ carries the latest
-- 10 with full content; the older 18 are on ?paged=2 and ?paged=3 and are
-- backfilled once by hand after this lands (the importer has no pagination).
-- The publisher is the existing organization "Northalsted" (3d0a8e79, the
-- alliance's own website). Posts rarely, so it is fetched daily. Not
-- auto-published: every article goes through the news quality gate.
-- A news source must link a Publisher organisation, so the organisation gains
-- the 'publisher' role beside 'organizer'.

update public.organizations
   set roles = array_append(coalesce(roles, '{}'), 'publisher'), updated_at = now()
 where id = '3d0a8e79-545a-4333-9221-ebbbc78c4733'
   and duplicate_of_id is null
   and not ('publisher' = any(coalesce(roles, '{}')));

insert into public.news_sources (name, slug, url, website_url, description, source_type, feed_type, category,
                                 fetch_frequency, is_active, auto_publish, is_aggregator, organization_id)
select 'Northalsted Business Alliance', 'northalsted', 'https://northalsted.com/news/feed/',
       'https://northalsted.com/',
       'News from the business alliance of Northalsted (Boystown), Chicago''s LGBTQ+ neighbourhood.',
       'rss', 'news', 'community', 1440, true, false, false,
       (select o.id from public.organizations o
         where o.id = '3d0a8e79-545a-4333-9221-ebbbc78c4733' and o.duplicate_of_id is null)
 where exists (select 1 from public.organizations o
                where o.id = '3d0a8e79-545a-4333-9221-ebbbc78c4733' and o.duplicate_of_id is null)
   and not exists (select 1 from public.news_sources where url ilike '%northalsted.com/news/feed%' or slug = 'northalsted');

do $verify$
begin
  if exists (select 1 from public.organizations where id = '3d0a8e79-545a-4333-9221-ebbbc78c4733' and duplicate_of_id is null)
     and not exists (select 1 from public.news_sources where url = 'https://northalsted.com/news/feed/' and is_active) then
    raise exception 'northalsted news source missing';
  end if;
end $verify$;
