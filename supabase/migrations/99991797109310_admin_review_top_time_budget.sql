-- admin_review_queue_top_refresh: stop rebuilding every source every hour,
-- and stop a slow tick from running into the 120 s pg_cron timeout.
--
-- Measured on prod, 2026-12-12. The cron runs
-- refresh_admin_review_queue_top_if_changed() hourly at :07
-- (99991796979417 moved it from every 10 minutes). Each run took 92-113 s
-- against pg_cron's 120 s statement timeout. At 09:07, 10:07 and 11:07 the
-- database was CPU-starved and the run hit the timeout three times, so the
-- automation auto-paused and the admin review snapshot froze for nine hours.
--
-- Two causes, both in the per-source cache this function keeps:
--
-- 1. The reuse rule was written for a 10-minute cadence. A source is reused
--    only while it is younger than 60 minutes, and dirty or untracked sources
--    only while younger than 19 minutes. On an hourly cadence the previous
--    rebuild is always just over 60 minutes old, so every tick rebuilt all
--    41 sources: the source states all carried the same refreshed_at
--    (08:07:03.96 and 20:07:01.91), i.e. nothing was ever reused on schedule.
--    A clean, tracked source is already protected by its dependency stamp, its
--    SLA boundary and its cache signature; the age cap only backs those up. It
--    is raised to 3 hours. Dirty and untracked sources still rebuild every
--    tick, as before.
--
-- 2. Nothing bounds a tick. The expensive sources are the dirty ones, which
--    rebuild every tick whatever the cap: event-quality (37.7k open issues,
--    joined to events), general-review (16.6k rows), business-quality,
--    tag-editorial and personality-publication. Timed one by one under the
--    same load, those five views alone took ~30 s (16 + 13 + 6 + 4 + 3 s on a
--    full read). A tick now stops starting new rebuilds after 60 s:
--    a source that would rebuild past that point keeps its previous slice,
--    is marked dirty again, and is rebuilt on the next tick. Sources are
--    visited oldest-rebuild first, so a source deferred this tick is first in
--    line next tick and none can be starved. The budget is checked only
--    before a rebuild starts, so the worst case is 60 s plus the slowest
--    single source plus the global stage, still under 120 s.
--
--    Only a source that already has cache state can be deferred. A source
--    with no state has never been built, and deferring it would leave it out
--    of the snapshot. Nothing is deferred when a manual full refresh is newer
--    than the cache (v_full_after_cache): then the slices must all be rebuilt
--    before they replace that snapshot.
--
-- What gets slower: under heavy load a changed source can show its previous
-- page-1 order for one extra hour. Resolved items still leave the inbox
-- immediately (get_admin_review_queue joins the cached ids back to the live
-- source views), and filtered or searched views do not use this cache.
--
-- The function is patched in place (pg_get_functiondef + exactly-once
-- replacements) rather than restated, as 99991796678822 did, so the rest of
-- the body survives. A missing anchor aborts: the body changed and this patch
-- must be redone against it.

do $patch$
declare
  v_def text;
  v_code text;
  v_from text;
  v_to text;
  v_count int;
  v_pairs text[][] := array[
    -- 1. declare the over-budget list
    array[
'  v_deferred text[] := ''{}'';
',
'  v_deferred text[] := ''{}'';
  v_over_budget text[] := ''{}'';
'],
    -- 2. visit the oldest rebuild first
    array[
'  for v_source in select r.* from public.admin_review_sources r where r.active order by r.queue_key loop
',
'  for v_source in
    select r.* from public.admin_review_sources r
    left join api_private.review_inbox_source_state st on st.source_key = r.queue_key
    where r.active
    order by st.refreshed_at asc nulls first, r.queue_key
  loop
'],
    -- 3. comment for the raised age cap
    array[
'    -- Reuse a clean, tracked source for up to 60 min, and any source (dirty,
',
'    -- Reuse a clean, tracked source for up to 3 hours, and any source (dirty,
'],
    -- 4. the raised age cap
    array[
'      and v_state.refreshed_at + interval ''60 minutes'' > v_as_of
',
'      and v_state.refreshed_at + interval ''3 hours'' > v_as_of
'],
    -- 5. the time budget, checked before a rebuild starts
    array[
'    insert into api_private.review_inbox_source_state(source_key, signature, refreshed_at)
',
'    -- Past the time budget: keep the previous slice, mark the source dirty
    -- and rebuild it first next tick. A never-built source is always built,
    -- and so is every source after a manual full refresh.
    if v_state.source_key is not null and not v_full_after_cache
      and clock_timestamp() - v_started > interval ''60 seconds'' then
      v_over_budget := v_over_budget || v_source.queue_key;
      continue;
    end if;

    insert into api_private.review_inbox_source_state(source_key, signature, refreshed_at)
'],
    -- 6. over-budget sources get a dirty mark too
    array[
'  select k, pg_current_xact_id() from unnest(v_deferred) k
',
'  select k, pg_current_xact_id() from unnest(v_deferred || v_over_budget) k
'],
    -- 7. report them
    array[
'    ''sources_deferred'', cardinality(v_deferred),
',
'    ''sources_deferred'', cardinality(v_deferred),
    ''sources_over_budget'', cardinality(v_over_budget),
']
  ];
  i int;
begin
  if to_regprocedure('public.refresh_admin_review_queue_top_if_changed()') is null then
    raise notice 'admin_review_top_time_budget: function absent, skipped';
    return;
  end if;
  v_def := pg_get_functiondef('public.refresh_admin_review_queue_top_if_changed()'::regprocedure);
  v_code := regexp_replace(pg_get_functiondef('public.refresh_admin_review_queue_top_if_changed()'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');

  -- Already patched (re-run): nothing to do.
  if strpos(v_code, 'v_over_budget') > 0 then
    raise notice 'admin_review_top_time_budget: already patched';
    return;
  end if;

  for i in 1 .. array_length(v_pairs, 1) loop
    v_from := v_pairs[i][1];
    v_to := v_pairs[i][2];
    v_count := (length(v_def) - length(replace(v_def, v_from, ''))) / length(v_from);
    if v_count <> 1 then
      raise exception 'admin_review_top_time_budget: anchor % found % times', i, v_count;
    end if;
    v_def := replace(v_def, v_from, v_to);
  end loop;

  execute v_def;
end
$patch$;

do $verify$
declare
  v_code text;
begin
  if to_regprocedure('public.refresh_admin_review_queue_top_if_changed()') is null then
    return;
  end if;
  v_code := regexp_replace(
    pg_get_functiondef('public.refresh_admin_review_queue_top_if_changed()'::regprocedure),
    '--[^\n]*', '', 'g');
  if strpos(v_code, 'interval ''3 hours'' > v_as_of') = 0
     or strpos(v_code, 'interval ''60 minutes''') > 0
     or strpos(v_code, 'clock_timestamp() - v_started > interval ''60 seconds''') = 0
     or strpos(v_code, 'v_state.source_key is not null and not v_full_after_cache') = 0
     or strpos(v_code, 'unnest(v_deferred || v_over_budget) k') = 0
     or strpos(v_code, 'order by st.refreshed_at asc nulls first') = 0
     -- the earlier patch must survive
     or strpos(v_code, 'interval ''19 minutes''') = 0
     or strpos(v_code, 'v_deferred := v_deferred || v_source.queue_key') = 0 then
    raise exception 'admin_review_top_time_budget: patch not present in the live definition';
  end if;
  -- The cron still calls the patched function hourly where it exists.
  if exists (select 1 from cron.job where jobname = 'admin_review_queue_top_refresh')
     and not exists (
       select 1 from cron.job
        where jobname = 'admin_review_queue_top_refresh'
          and command ilike '%refresh_admin_review_queue_top_if_changed()%') then
    raise exception 'admin_review_top_time_budget: the cron no longer calls the patched function';
  end if;
end
$verify$;
