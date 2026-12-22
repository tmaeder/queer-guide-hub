-- Review inbox cache tables become UNLOGGED.
--
-- Supabase Realtime's postgres_changes poller decodes every WAL record, so its
-- cost tracks total WAL volume (the largest single item in pg_stat_statements,
-- 8% of DB time since 2026-11-22). These four tables are rebuilt by
-- refresh_admin_review_queue_top_if_changed() and were the top WAL writers:
-- that function alone logged 105 GB, with 369M row writes on
-- review_inbox_source_top and 87M on admin_review_queue_top.
--
-- UNLOGGED writes no WAL. After a crash Postgres truncates unlogged tables. All
-- four go together on purpose: an empty review_inbox_source_state makes every
-- source "never built", which the refresh always rebuilds, so a crash costs one
-- rebuild instead of leaving stale state pointing at empty slices.
--
-- search_reindex_queue goes too (3.3M row writes; every entity write appends
-- and the drain deletes). It is a work queue, not a cache: a crash empties it,
-- and entities edited since the last drain keep their old search document
-- until their next write. Accepted for the WAL saving.
--
-- Order matters: source_top references source_state, and an unlogged table may
-- reference a logged one but not the other way round.
--
-- SET UNLOGGED rewrites the table under ACCESS EXCLUSIVE; all four are small
-- (largest 12 MB). The lock is retried with a short timeout so a busy reader
-- delays the migration instead of queueing every new reader behind it.

do $$
declare
  t text;
  attempt int;
begin
  foreach t in array array[
    'api_private.review_inbox_source_top',
    'api_private.review_inbox_source_state',
    'api_private.review_inbox_dirty',
    'public.admin_review_queue_top',
    'public.search_reindex_queue'
  ] loop
    if to_regclass(t) is null then
      raise notice '% absent; skipped', t;
      continue;
    end if;
    if (select relpersistence from pg_class where oid = to_regclass(t)) = 'u' then
      continue;
    end if;
    for attempt in 1..20 loop
      begin
        perform set_config('lock_timeout', '2s', true);
        execute format('alter table %s set unlogged', t);
        exit;
      exception when lock_not_available then
        if attempt = 20 then raise; end if;
        perform pg_sleep(2);
      end;
    end loop;
  end loop;
end
$$;

do $verify$
declare
  v_bad text;
begin
  select string_agg(c.oid::regclass::text, ', ') into v_bad
  from pg_class c
  where c.oid in (
    to_regclass('api_private.review_inbox_source_top'),
    to_regclass('api_private.review_inbox_source_state'),
    to_regclass('api_private.review_inbox_dirty'),
    to_regclass('public.admin_review_queue_top'),
    to_regclass('public.search_reindex_queue')
  ) and c.relpersistence <> 'u';
  if v_bad is not null then
    raise exception 'still logged: %', v_bad;
  end if;
end
$verify$;
