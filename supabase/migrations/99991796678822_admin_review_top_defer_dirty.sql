-- admin_review_queue_top_refresh: rebuild a source that only went dirty at
-- most every ~20 minutes.
--
-- Measured 2026-12-07 on prod: every 10-minute tick took ~96 s and rebuilt
-- 35 of 41 sources. The per-source cache in refresh_admin_review_queue_top_if_changed
-- reused a source only when ALL of these held: not marked dirty, refreshed in
-- the last 10-14 min, and its view's dependency stamp still matched. None of
-- them holds for long here:
--   * dirty marks come from statement-level triggers on events, venues,
--     unified_tags, cities, personalities, organizations, marketplace_listings,
--     ... which fire on every statement, so their sources are dirty every tick;
--   * five sources are untracked (their views call functions or now()) and two
--     have a stale dependency stamp (general-review, moderation), so those seven
--     rebuilt every tick even when nothing changed;
--   * the 10-14 min age limit against a 10-min cadence forced the rest.
-- The expensive sources are among the always-rebuilt ones: event-quality
-- (36.7k rows), general-review (16k), tag-editorial (0 rows but a 5 s view).
--
-- New rule: a source whose cache signature, SLA boundary and age (< 60 min)
-- hold is reused when it was rebuilt within the last 19 minutes, even if it
-- is dirty, untracked or stale-stamped. A deferred dirty mark is written back,
-- so the source rebuilds on the next tick past 19 minutes instead of waiting
-- for the 60-minute limit. Clean, tracked sources are reused for up to 60 min.
--
-- Cost: a NEW review item can take up to ~20 min (plus one tick) to appear in
-- the cached default inbox view. Resolved items still leave it immediately:
-- get_admin_review_queue joins the cached ids back to the live source views.
-- Filtered or searched views do not use the cache.
--
-- The function is patched in place (pg_get_functiondef + exactly-once
-- replacements) rather than restated, so its comments and any later edits
-- elsewhere in the body survive. A missing anchor aborts: the body changed and
-- this patch must be redone against it.

do $patch$
declare
  v_def text;
  v_from text;
  v_to text;
  v_count int;
  v_pairs text[][] := array[
    -- 1. declare the deferred-key list
    array[
'  v_full_after_cache boolean;
',
'  v_full_after_cache boolean;
  v_deferred text[] := ''{}'';
'],
    -- 2. the reuse rule
    array[
'    if not v_full_after_cache and v_state.signature = v_signature
      and not (v_source.queue_key = any(v_dirty))
      and (v_state.next_sla_at is null or v_state.next_sla_at > v_as_of)
      and v_state.refreshed_at + make_interval(mins => 10 + get_byte(decode(md5(v_source.queue_key), ''hex''), 0) % 5) > v_as_of
      and exists (
        select 1 from api_private.review_inbox_tracked_sources t
        cross join lateral api_private.review_inbox_dependency_stamp(to_regclass(format(''public.%I'', v_source.view_name))) d
        where t.source_key = v_source.queue_key and d.trackable and d.stamp = t.dependency_stamp
      ) then
      v_reused := v_reused + 1;
      continue;
    end if;
',
'    -- Reuse a clean, tracked source for up to 60 min, and any source (dirty,
    -- untracked or stale-stamped) rebuilt in the last 19 min. A deferred dirty
    -- mark is written back after the loop.
    if not v_full_after_cache and v_state.signature = v_signature
      and (v_state.next_sla_at is null or v_state.next_sla_at > v_as_of)
      and v_state.refreshed_at + interval ''60 minutes'' > v_as_of
      and (
        v_state.refreshed_at + interval ''19 minutes'' > v_as_of
        or (not (v_source.queue_key = any(v_dirty))
          and exists (
            select 1 from api_private.review_inbox_tracked_sources t
            cross join lateral api_private.review_inbox_dependency_stamp(to_regclass(format(''public.%I'', v_source.view_name))) d
            where t.source_key = v_source.queue_key and d.trackable and d.stamp = t.dependency_stamp
          ))
      ) then
      if v_source.queue_key = any(v_dirty) then
        v_deferred := v_deferred || v_source.queue_key;
      end if;
      v_reused := v_reused + 1;
      continue;
    end if;
'],
    -- 3. write deferred dirty marks back before any return
    array[
'  -- Retain the full-projection UNION type canary without reading source rows.
',
'  insert into api_private.review_inbox_dirty(source_key, transaction_id)
  select k, pg_current_xact_id() from unnest(v_deferred) k
  on conflict do nothing;

  -- Retain the full-projection UNION type canary without reading source rows.
'],
    -- 4. report deferrals
    array[
'    ''sources_refreshed'', v_refreshed, ''sources_reused'', v_reused,
',
'    ''sources_refreshed'', v_refreshed, ''sources_reused'', v_reused,
    ''sources_deferred'', cardinality(v_deferred),
']
  ];
  i int;
begin
  if to_regprocedure('public.refresh_admin_review_queue_top_if_changed()') is null then
    raise notice 'admin_review_top_defer_dirty: function absent, skipped';
    return;
  end if;
  v_def := pg_get_functiondef('public.refresh_admin_review_queue_top_if_changed()'::regprocedure);

  for i in 1 .. array_length(v_pairs, 1) loop
    v_from := v_pairs[i][1];
    v_to := v_pairs[i][2];
    v_count := (length(v_def) - length(replace(v_def, v_from, ''))) / length(v_from);
    if v_count <> 1 then
      raise exception 'admin_review_top_defer_dirty: anchor % found % times', i, v_count;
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
  v_code := regexp_replace(pg_get_functiondef('public.refresh_admin_review_queue_top_if_changed()'::regprocedure), '--[^\n]*', '', 'g');
  if strpos(v_code, 'interval ''19 minutes''') = 0
     or strpos(v_code, 'v_deferred := v_deferred || v_source.queue_key') = 0
     or strpos(v_code, 'from unnest(v_deferred) k') = 0 then
    raise exception 'admin_review_top_defer_dirty: patch not present in the live definition';
  end if;
end
$verify$;
