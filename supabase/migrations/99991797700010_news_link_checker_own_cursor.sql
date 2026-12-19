-- News link checker: own cursor, and a batch size that can cover the corpus.
--
-- news-link-checker ordered its work list by news_articles.last_verified_at,
-- which run_news_trust_recompute also stamps nightly on recent articles. So
-- recent articles were never probed: the checker kept taking old ones. It ran
-- once a day with batch_limit 25 against ~66k live articles (a ~7-year cycle).
-- Measured 2026-12-19: 25 link_health signals per day.
--
-- link_checked_at is its own cursor (NULL first, newest article first). The
-- automation moves to hourly with batch_limit 80 (~1,900/day, a ~35-day cycle).

alter table public.news_articles add column if not exists link_checked_at timestamptz;

comment on column public.news_articles.link_checked_at is
  'When news-link-checker last took this article (its work-list cursor).';

create index if not exists news_articles_link_check_queue_idx
  on public.news_articles (link_checked_at asc nulls first, published_at desc nulls last)
  where duplicate_of_id is null;

update public.content_versioned_tables
set ignore_columns = array_append(ignore_columns, 'link_checked_at')
where table_name = 'news_articles'
  and not ('link_checked_at' = any (ignore_columns));

update public.admin_automations
set action = jsonb_set(action, '{job,body,batch_limit}', '80'::jsonb)
where slug = 'news_link_checker'
  and action -> 'job' -> 'body' ? 'batch_limit';

do $$
begin
  if exists (select 1 from public.admin_automations where slug = 'news_link_checker') then
    perform public.cron_reschedule_logged('news_link_checker', '54 * * * *', 'news_link_checker_own_cursor_2026_12');
  else
    raise notice 'news_link_checker automation absent; nothing rescheduled';
  end if;
end
$$;
