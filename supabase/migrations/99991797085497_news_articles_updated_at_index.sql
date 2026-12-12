-- News title translation: every run timed out before translating anything.
--
-- translate-i18n-batch reads its batch with
--   select id, title, title_i18n from news_articles
--   where title is not null and (title_i18n->>'<locale>') is null
--   order by updated_at asc nulls last limit 80
-- news_articles has no index on updated_at, so this is a sequential scan of
-- the whole table plus a sort. EXPLAIN ANALYZE on prod (2026-12-12): 43s,
-- against PostgREST's 8s statement timeout. All ten news title targets
-- answered HTTP 500 on every run: 183 to 287 consecutive failures, no
-- successful run since 2026-11-29 to 2026-12-04 (fr since 2026-12-11).
--
-- 1. An index on updated_at lets the query read rows in order and stop once it
--    has its batch. Untranslated titles are common among the oldest rows (76
--    of the oldest 500 lack de, 399 lack ar), so it stops after a few hundred.
-- 2. The planner estimated 347 rows for "title_i18n->>'de' is null" against
--    42,510 real ones (its default for an expression it has no statistics
--    on). At that estimate an ordered index scan looks expensive and it may
--    keep the sequential scan. One expression statistic per translation
--    locale gives it the real share.
--
-- Locales are the ten in supabase/functions/_shared/locales.ts
-- TRANSLATION_LOCALES.

do $idx$
declare
  v_attempt int := 0;
begin
  loop
    v_attempt := v_attempt + 1;
    begin
      set local lock_timeout = '2s';
      create index if not exists news_articles_updated_at_idx
        on public.news_articles (updated_at);
      exit;
    exception when lock_not_available then
      if v_attempt >= 20 then
        raise exception 'could not lock news_articles to build news_articles_updated_at_idx in 20 attempts; re-run the deploy';
      end if;
      perform pg_sleep(2);
    end;
  end loop;
end
$idx$;

-- The 2s limit above is for the index build only. CREATE STATISTICS and
-- ANALYZE take a lock that writers do not wait on but autovacuum holds.
--
-- These are session SETs, reset at the end of the file, not SET LOCAL.
-- `supabase db push` does not wrap a migration in a transaction block, so a
-- top-level SET LOCAL is a no-op there ("WARNING (25P01): SET LOCAL can only be
-- used in transaction blocks" in the 2026-12-12 15:09 deploy), and the ANALYZE
-- below then ran at the full default target under the 2-minute
-- statement_timeout and was cancelled (SQLSTATE 57014). Measured on prod the
-- same day: ANALYZE of these three columns at the default target ran past two
-- minutes.
set lock_timeout = '120s';
set statement_timeout = '15min';

do $stx$
declare
  v_locale text;
begin
  foreach v_locale in array array['es','fr','de','pt','it','ru','zh','ja','ko','ar'] loop
    execute format(
      'create statistics if not exists public.%I on ((title_i18n ->> %L)) from public.news_articles',
      'news_articles_title_i18n_' || v_locale || '_stx',
      v_locale
    );
  end loop;
end
$stx$;

-- Full-table ANALYZE timed out on unrelated large content/translation columns,
-- rolling back the index and blocking every following migration. Collect only
-- the batch query's columns; title_i18n also covers all expression statistics.
-- Bound the initial sample (7,500 rows instead of 30,000); the normal target
-- returns with the reset below.
set default_statistics_target = 25;
analyze public.news_articles (updated_at, title_i18n, title);
reset default_statistics_target;
reset statement_timeout;
reset lock_timeout;

do $verify$
declare
  v_stx  int;
  v_plan text;
begin
  if to_regclass('public.news_articles_updated_at_idx') is null then
    raise exception 'news_articles_updated_at_idx was not created';
  end if;

  select count(*) into v_stx
  from pg_statistic_ext
  where stxrelid = 'public.news_articles'::regclass
    and stxname like 'news_articles\_title\_i18n\_%\_stx';
  if v_stx <> 10 then
    raise exception 'expected 10 title_i18n expression statistics on news_articles, found %', v_stx;
  end if;

  -- The plan is reported, not asserted: a planner cost decision is not worth
  -- failing every queued migration over. Check it after deploy.
  execute $q$explain (format json)
    select id, title, title_i18n from public.news_articles
    where title is not null and (title_i18n ->> 'de') is null
    order by updated_at asc nulls last limit 80$q$
    into v_plan;  -- format json is one row; format text would return only its first line
  if position('news_articles_updated_at_idx' in v_plan) = 0 then
    raise warning 'news title batch query does not use news_articles_updated_at_idx yet: %', v_plan;
  end if;
end
$verify$;
