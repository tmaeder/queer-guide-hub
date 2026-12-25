-- Drop six empty tables that nothing reads or writes (tech-debt sweep, 2026-12-25).
--
-- Measured on prod before this file was written. Every table has:
--   * 0 rows (exact count(*)), and 0 inserts in pg_stat_user_tables;
--   * no reference in app, worker, edge-function, script, scraper, extension,
--     mobile or e2e code (only the generated types.ts, updated in the same PR);
--   * no reference in any function body, view, cron command or
--     admin_automations action, no user trigger, no publication membership;
--   * no inbound foreign key from outside this list.
--
--   trip_collection_items, trip_collections  -- curated trip lists, never built
--   itinerary_draft_cache                    -- trip-suggest cache, never written
--   ntfy_subscriptions                       -- the ntfy service config was
--                                               removed in #5229
--   group_comment_likes                      -- group comments have no like UI
--   content_threads                          -- editorial comments, never built
--
-- Same shape as 99991795202234: a table that gained rows or a dependency since
-- measurement is SKIPPED with a notice, so a changed premise cannot abort
-- db push for the whole repo. Drops are RESTRICT, never CASCADE.

set local lock_timeout = '5s';

do $drop$
declare
  t text;
  n bigint;
  deps int;
begin
  -- trip_collection_items references trip_collections, so it goes first.
  foreach t in array array[
    'trip_collection_items',
    'trip_collections',
    'itinerary_draft_cache',
    'ntfy_subscriptions',
    'group_comment_likes',
    'content_threads'
  ] loop
    if to_regclass('public.' || t) is null then
      raise notice 'skip %: already absent', t;
      continue;
    end if;

    execute format('select count(*) from public.%I', t) into n;
    if n > 0 then
      raise notice 'skip %: now holds % rows', t, n;
      continue;
    end if;

    -- content_threads references itself (replies); that is not a dependency.
    select count(*) into deps
    from (
      select 1 from pg_constraint k
       where k.confrelid = ('public.' || t)::regclass
         and k.conrelid <> k.confrelid
      union all
      select 1 from pg_depend d
        join pg_rewrite r on r.oid = d.objid
       where d.classid = 'pg_rewrite'::regclass
         and d.refobjid = ('public.' || t)::regclass
         and r.ev_class <> ('public.' || t)::regclass
    ) x;
    if deps > 0 then
      raise notice 'skip %: % inbound dependencies', t, deps;
      continue;
    end if;

    begin
      execute format('drop table public.%I', t);
      raise notice 'dropped %', t;
    exception when dependent_objects_still_exist or lock_not_available then
      raise notice 'skip %: %', t, sqlerrm;
    end;
  end loop;
end
$drop$;
