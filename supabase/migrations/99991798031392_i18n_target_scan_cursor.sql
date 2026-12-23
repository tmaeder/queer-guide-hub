-- Translation targets: a scan cursor, and expression statistics on events.
--
-- translate-i18n-batch read each batch with
--   ... where <field> is not null and (<field>_i18n->>'<locale>') is null
--   order by updated_at asc limit <4 x batch>
-- Applying a translation does not move a row in that order, so every
-- translated row stays at the front and each run re-reads all of them before
-- reaching untranslated rows. Measured on prod 2026-12-23 (EXPLAIN ANALYZE):
--   marketplace_listings/title/ar  3,180 translated rows read for 80, 7.7 s
--   news_articles/title/ar         4,495 rows read for 80, 2.6 s warm
--   events/description/ar          planner estimated 57 matches (no statistics
--                                  on the jsonb expression), read all 11,722
--                                  upcoming events and sorted them, 9.9 s
-- against PostgREST's 8 s statement timeout: 270 failed jobs a day.
--
-- 1. i18n_translation_targets.scan_after: the function now reads in id order
--    after this id and stores the id it stopped at, so a run reads about one
--    batch. It is reset to NULL at the end of the table (the next run starts
--    from the beginning and picks up rows added or skipped since). Same
--    queries with a cursor: marketplace 0.22 s, news 0.08 s, events 0.012 s.
-- 2. events: one expression statistic per translation locale on title_i18n
--    and description_i18n. Without them the planner still estimates 57 rows
--    for the events query and sorts all upcoming events (11 s with a cursor).
--    news_articles has them since 99991797085497; marketplace_listings needs
--    none (its default estimate already exceeds the batch size).
--
-- Locales are the ten in supabase/functions/_shared/locales.ts
-- TRANSLATION_LOCALES.

alter table public.i18n_translation_targets add column if not exists scan_after text;

comment on column public.i18n_translation_targets.scan_after is
  'translate-i18n-batch reads rows with id > scan_after in id order and stores the last id it consumed; NULL = start of the table.';

-- `supabase db push` does not wrap a migration in a transaction block, so a
-- top-level SET LOCAL is a no-op (see 99991797085497); session SETs, reset below.
set lock_timeout = '120s';
set statement_timeout = '15min';

do $stx$
declare
  v_locale text;
  v_col text;
begin
  foreach v_col in array array['title_i18n', 'description_i18n'] loop
    foreach v_locale in array array['es','fr','de','pt','it','ru','zh','ja','ko','ar'] loop
      execute format(
        'create statistics if not exists public.%I on ((%I ->> %L)) from public.events',
        'events_' || v_col || '_' || v_locale || '_stx',
        v_col,
        v_locale
      );
    end loop;
  end loop;
end
$stx$;

set default_statistics_target = 25;
analyze public.events (title_i18n, description_i18n, start_date, id);
reset default_statistics_target;
reset statement_timeout;
reset lock_timeout;

do $verify$
declare
  v_stx int;
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'i18n_translation_targets' and column_name = 'scan_after'
  ) then
    raise exception 'i18n_translation_targets.scan_after was not added';
  end if;

  select count(*) into v_stx
    from pg_statistic_ext
   where stxrelid = 'public.events'::regclass
     and stxname ~ '^events_(title|description)_i18n_[a-z]{2}_stx$';
  if v_stx <> 20 then
    raise exception 'expected 20 i18n expression statistics on events, found %', v_stx;
  end if;
end
$verify$;
