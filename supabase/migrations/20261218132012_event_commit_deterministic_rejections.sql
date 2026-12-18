-- Undated or untitled events are rejections, not commit failures.
--
-- event_ingestion_queue auto-paused on 2026-12-16 10:38 and event publishing
-- stopped (478 commits on 12-17, 9 on 12-18). Three cohorts in a row each held
-- human-approved events with no start date. commit_event_staging_item raised
-- event_missing_start_date, commit_event_staging_batch did what the design
-- asks (disposition='rejected', reason on the row), and then logged the
-- ingestion_event with expected_rejection=false. run_ingestion_domain_sql_stage
-- counts every commit error whose expected_rejection is not true as
-- items_failed, the worker treats items_failed > 0 as a stage error, and three
-- of those auto-pause the domain. The hourly backstop ev_drain_dedup then
-- carried events until it auto-paused too (2026-12-17 19:23).
--
-- Retrying cannot change a missing date or title: the row is already
-- rejected with its reason. So both join event_city_resolution_refused as
-- expected rejections. The batch then returns action='rejected' (which the
-- SQL stage does not count as failed for events) and the ingestion_event is
-- excluded from the failure count.
--
-- Nothing else changes: other commit errors still fail the stage, and the
-- validator keeps E_MISSING_START_DATE. Undated rows reach commit only after
-- a human or review approval, and commit is where those are dispositioned.
--
-- The body is patched with one exact replacement on the live definition, not
-- restated, so later edits to the function survive.
set local lock_timeout = '5s';

do $patch$
declare
  v_def text := pg_get_functiondef('public.commit_event_staging_batch(integer)'::regprocedure);
  v_old constant text := $old$v_expected_rejection := SQLSTATE='23514' AND SQLERRM LIKE 'event_city_resolution_refused:%';$old$;
  v_new constant text := $new$v_expected_rejection := (SQLSTATE='23514' AND SQLERRM LIKE 'event_city_resolution_refused:%')
        OR (SQLSTATE='P0001' AND (SQLERRM LIKE 'event_missing_start_date:%' OR SQLERRM LIKE 'event_missing_title:%'));$new$;
begin
  if position(v_new in v_def) > 0 then
    return; -- already applied
  end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'commit_event_staging_batch: expected exactly one expected_rejection assignment';
  end if;
  execute replace(v_def, v_old, v_new);
end $patch$;

do $verify$
declare
  v_def text := pg_get_functiondef('public.commit_event_staging_batch(integer)'::regprocedure);
begin
  if position($t$SQLERRM LIKE 'event_missing_start_date:%'$t$ in v_def) = 0
     or position($t$SQLERRM LIKE 'event_missing_title:%'$t$ in v_def) = 0
     or position($t$SQLERRM LIKE 'event_city_resolution_refused:%'$t$ in v_def) = 0 then
    raise exception 'commit_event_staging_batch: expected-rejection classes missing after patch';
  end if;
  -- The raises being classified must still exist with the default SQLSTATE.
  if position($t$RAISE EXCEPTION 'event_missing_start_date: staging=%'$t$
       in pg_get_functiondef('public.commit_event_staging_item(uuid,text)'::regprocedure)) = 0 then
    raise exception 'commit_event_staging_item no longer raises event_missing_start_date as expected';
  end if;
end $verify$;
