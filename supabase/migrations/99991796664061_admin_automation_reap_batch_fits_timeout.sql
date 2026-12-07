-- admin_automation_reap: make a tick fit its timeout again, and stop a backlog
-- from re-filing the same feedback thousands of times.
--
-- From 2026-12-07 02:39 every admin_automation_reap tick (every minute, 120s
-- statement_timeout) timed out: 429 failures in 15h. Each tick rolled back, so
-- from 03:39 no automation run closed at all (12.9k left 'running') while the
-- wedged reaper burned ~120s of CPU every minute. That load starved public
-- reads: rpc_venues_ranked hit anon's 3s timeout and the /venues rails rendered
-- empty.
--
-- The cost is per closed run. automation_failure_feedback ->
-- report_automation_failure upserts the automation's community_submissions row,
-- which fires ~14 triggers (content revision, audit, embedding notify ...).
-- Measured on prod in a rolled-back transaction: 100 runs took 81s under load.
--
-- 1. A 'partial' run closed more than an hour after it started is the reaper
--    catching up, not a fresh signal: it is the same "outcome unknown" warning
--    the automation's open feedback row already carries. It is still recorded
--    on the run row; it just does not re-file feedback. 'error' runs and
--    'partial' runs closed on time (timeout + grace, minutes) report as before.
-- 2. The reaper closes 200 runs per tick instead of 500, so a slow tick still
--    commits. With (1), 200 runs is a few seconds; 200/min against ~15/min new
--    runs drains the backlog in about an hour.
--
-- Both are patched from the LIVE bodies at exactly-once anchors and are
-- idempotent, so a re-run (db push after a live apply) changes nothing.

-- functiondef-assert-ok: the patch block reads the LIVE body and re-executes it after an
-- exactly-once anchor replace, so it must keep the body's comments; the verify block strips them.
do $patch$
declare
  v_sig  regprocedure := 'public.automation_failure_feedback_trigger()'::regprocedure;
  v_src  text := pg_get_functiondef(v_sig);
  v_from text := E'  IF NEW.status IN (''error'', ''partial'') THEN\n    PERFORM public.report_automation_failure(NEW);';
  v_to   text := E'  IF NEW.status = ''error''\n     OR (NEW.status = ''partial'' AND NEW.finished_at - NEW.started_at <= interval ''1 hour'') THEN\n    PERFORM public.report_automation_failure(NEW);';
begin
  if position(v_to in v_src) > 0 then
    raise notice 'automation_failure_feedback_trigger already skips late partial runs';
  elsif (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1 then
    raise exception 'anchor not found exactly once in automation_failure_feedback_trigger';
  else
    execute replace(v_src, v_from, v_to);
  end if;

  v_sig  := 'public.admin_automation_reap_runs(integer)'::regprocedure;
  v_src  := pg_get_functiondef(v_sig);
  v_from := 'ORDER BY started_at,id LIMIT 500) run';
  v_to   := 'ORDER BY started_at,id LIMIT 200) run';
  if position(v_to in v_src) > 0 then
    raise notice 'admin_automation_reap_runs already batches 200';
  elsif (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1 then
    raise exception 'anchor not found exactly once in admin_automation_reap_runs';
  else
    execute replace(v_src, v_from, v_to);
  end if;
end
$patch$;

do $verify$
begin
  if position('ORDER BY started_at,id LIMIT 200) run'
              in regexp_replace(pg_get_functiondef('public.admin_automation_reap_runs(integer)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'admin_automation_reap_runs batch limit not applied';
  end if;
  if position('NEW.finished_at - NEW.started_at <= interval ''1 hour'''
              in regexp_replace(pg_get_functiondef('public.automation_failure_feedback_trigger()'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'automation_failure_feedback_trigger late-partial guard not applied';
  end if;
  if position('PERFORM public.report_automation_failure(NEW)'
              in regexp_replace(pg_get_functiondef('public.automation_failure_feedback_trigger()'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'automation_failure_feedback_trigger lost its failure report';
  end if;
end
$verify$;
