-- Give event_type_title_fill a partial index so its hourly check stops
-- reading the whole events table.
--
-- 99991797060610 moved this job from :20 to :57 to clear the :20 startup
-- timeouts. The timeouts followed it. Median run time of seven every-minute
-- jobs (news_fill_rss, ingestion_queue_dispatch, news_resanitize,
-- geo_reverify_review_backlog, dedup_venue_batch, reap-stuck-workflow-runs,
-- review_research), measured on prod:
--
--                              :20       :57       other minutes
--   before (job at :20)      10.6 s     0.8 s     ~0.9 s
--   after  (job at :57)       1.2 s     7.1 s     ~0.7 s
--
-- and since the move :57 has had startup timeouts in 9 of 16 hours. At 07:57
-- on 2026-12-13 the job ran from :01.9 to :10.0; a dozen jobs that normally
-- take under a second all finished between :10.0 and :10.4, and three more
-- hit `job startup timeout`. So the stall belongs to the job, not the minute,
-- and 99991797060610's account of :20 (density plus review_worklist_refresh)
-- was incomplete: this job was the larger part of it.
--
-- Its backlog is empty (0 events waiting), yet every run seq-scans all
-- ~94,000 events to find that out: 4.1 s on prod for the selection alone,
-- about 8 s for the whole run. This index holds only the rows still waiting,
-- with the same predicate as the function's WHERE clause and the same sort
-- key, so the selection reads a near-empty index instead of the table.
--
-- The predicate must stay textually equal to the selection in
-- api_private.run_event_type_title_fill (99991796147625); if that WHERE
-- changes, the planner can no longer prove the index applies and the seq scan
-- returns silently. src/lib/__tests__/eventTypeTitleFillPendingIndex.test.ts
-- checks the two against each other.
--
-- Cost: building the index holds a SHARE lock on events (writes wait) for
-- about as long as the seq scan, a few seconds; CONCURRENTLY is not available
-- inside a migration. Acquiring the lock retries under a short lock_timeout
-- rather than queueing every reader and writer behind it. After that, each
-- write to an event evaluates the predicate once.
--
-- The retry budget is 120 attempts of a 2s lock wait plus a 2s pause, about
-- 8 minutes. It was 20 attempts (about 80s) when this first ran, and the
-- 2026-12-13 09:36Z deploy failed with 'could not lock public.events after 20
-- attempts': event_completeness_recompute (35 */3) held a write lock on events
-- for about 3 minutes. The longest regular writers measured that day were
-- event_quality_cluster_refresh 6m00s, event_auto_archive 3m57s,
-- enrich-logos-events 3m55s and event_completeness_recompute 3m51s, so 8
-- minutes outlasts any one of them. The deploy job's limit is 20 minutes.
-- The retried deploy applied it at 09:40:52Z; this budget is the one later
-- index migrations on events should copy.
--
-- Undo: drop index public.events_event_type_title_fill_pending_idx.

set local statement_timeout = '600s';

do $index$
declare
  v_try int := 0;
begin
  if to_regclass('public.events_event_type_title_fill_pending_idx') is not null then
    raise notice 'events_event_type_title_fill_pending_idx already exists';
    return;
  end if;
  loop
    v_try := v_try + 1;
    begin
      set local lock_timeout = '2s';
      create index events_event_type_title_fill_pending_idx
        on public.events (start_date desc nulls last)
        where duplicate_of_id is null
          and coalesce(event_type, '') in ('', 'other')
          and not (coalesce(enrichment_status, '{}'::jsonb) ? 'event_type_title_fill');
      exit;
    exception when lock_not_available then
      if v_try >= 120 then
        raise exception 'could not lock public.events after % attempts', v_try;
      end if;
      perform pg_sleep(2);
    end;
  end loop;
end $index$;

do $verify$
declare
  v_bad int;
begin
  -- P1: the index exists, is valid, and is on public.events.
  select count(*) into v_bad
    from (select 1) s
   where not exists (
     select 1
       from pg_index i
       join pg_class c on c.oid = i.indexrelid
      where c.oid = to_regclass('public.events_event_type_title_fill_pending_idx')
        and i.indrelid = 'public.events'::regclass
        and i.indisvalid
        and i.indpred is not null);
  if v_bad <> 0 then
    raise exception 'P1 failed: events_event_type_title_fill_pending_idx missing, invalid or not partial';
  end if;

  -- P2: its predicate names the three conditions the function filters on.
  select count(*) into v_bad
    from (select pg_get_expr(i.indpred, i.indrelid) p
            from pg_index i
           where i.indexrelid = to_regclass('public.events_event_type_title_fill_pending_idx')) s
   where s.p not like '%duplicate_of_id IS NULL%'
      or s.p not like '%event_type%'
      or s.p not like '%event_type_title_fill%';
  if v_bad <> 0 then
    raise exception 'P2 failed: index predicate does not match the event_type_title_fill selection';
  end if;
end $verify$;
