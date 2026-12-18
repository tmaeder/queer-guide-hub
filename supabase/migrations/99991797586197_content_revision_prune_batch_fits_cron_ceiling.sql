-- content_revision_prune auto-paused on 2026-12-17 and took the 5.65 GB
-- content_revisions table's only janitor with it. This re-arms it at a batch
-- that fits inside the pg_cron statement ceiling.
--
-- WHAT HAPPENED, from admin_automation_runs rather than from inference. The
-- hourly job's own run rows show the runtime creeping and then tipping over:
--
--   16:39  success   1.7s
--   18:39  success  45.3s
--   19:39  success  26.5s
--   20:39  error   120.0s   (21:39:01 -> 21:41:01, exactly 120s)
--   21:39  error   120.0s
--   22:39  error   120.0s   auto_paused, consecutive_failures >= 3
--
-- Exactly 120 seconds on all three is the pg_cron statement timeout, not a
-- logic error -- the job was simply asked to delete 50,000 rows from a table
-- that had grown past what fits in two minutes.
--
-- WHY IT IS STILL DEAD, and why re-enabling the registry row is not enough.
-- auto-pause sets enabled=false and does NOT unschedule; the nightly
-- automation_cron_sync then unscheduled it. Measured: `select * from cron.job
-- where command ilike '%content_revision_prune%'` returns ZERO rows today.
-- This automation is action->>'type' = 'rpc', and sync_automations_to_cron()
-- branch (d) can only recreate a job for a row it can derive a command for --
-- every rpc automation is scheduled by its own migration, which is why this
-- file calls cron.schedule rather than relying on the reconciler. (The
-- migration that last set this job up, 99991792001788, used cron.alter_job;
-- that requires the job to exist, so it is the wrong verb now.)
--
-- THE BATCH IS MEASURED, NOT CHOSEN. One real batch was run against
-- production before this file was written:
--
--   run_content_revision_prune(10000, 21) -> deleted 10000, 64.0s
--
-- i.e. ~6.4 ms per row on a 5.65 GB / 1.7M-row table carrying three indexes
-- and wide before/after jsonb. At that rate the shipped 50,000 needs ~320s,
-- which cannot fit a 120s ceiling at any time of day, and 10,000 at 64s
-- leaves no headroom for a loaded instance -- which is how 45s became a
-- timeout in the first place. 5,000 is ~32s measured, a ~3.7x margin.
--
-- Capacity still clears the queue with room to spare. 5,000/hour = 120,000/day
-- against ~40,700 system revisions written per day (re-measured over the last
-- 24h grouped by source_table, as the retention entry in CLAUDE.md instructs),
-- so steady state costs ~1,700 rows and ~11s per run. The 114,715-row backlog
-- left after the probe batch above drains in about a day.
--
-- THE SCHEDULE IS :39, NOT :20, AND THAT IS NOT COSMETIC. 99991792001788 put
-- this job at '20 * * * *'; 99991797060610 then moved nine hourly jobs OFF
-- minute :20 because a pile-up there was costing pg_cron STARTUP timeouts --
-- recorded as `partial` runs, which never move consecutive_failures, so those
-- jobs read healthy while running one hour in five or six. Its own table shows
-- content_revision_prune at 23 runs / 1 startup timeout / 14 s back then, and
-- it reassigned the job to '39 * * * *'. A first draft of this file carried
-- the older ':20' forward and silently reverted that, which
-- src/lib/__tests__/cronMinute20StartupTimeouts.test.ts caught -- it asserts
-- corpus-wide that no later migration moves one of the nine back to :19/:20.
-- That guard is the owner of this rule, so nothing here re-asserts it.
--
-- NOT CHANGED, deliberately:
--   * The function body. The DELETE is already bounded by p_batch and the
--     partial index content_revisions_prune_idx (created_at) WHERE
--     actor_kind='system' already serves its predicate exactly. The
--     `remaining` count was briefly suspected of being the unbounded half,
--     and measuring refuted it: a bounded probe over the same predicate
--     counted 124,670 rows in 2.76s. The earlier timeout that suggested
--     otherwise came from a DIFFERENT query of mine that also counted
--     actor_kind <> 'system' over all 1.7M rows.
--   * The p_batch DEFAULT of 50000. The cron command passes the batch
--     explicitly, so the default is never reached from here, and 99991792001788
--     asserts that default in its own verify block.
--   * The 21-day horizon and the human/declared exemption.
--
-- enabled and consecutive_failures are reset TOGETHER on purpose: enabling
-- without clearing the counter leaves the row one failure from pausing again,
-- and clearing the counter without enabling produces exactly the
-- "auto-paused then recovered" shape (consecutive_failures=0 AND
-- last_run_status='success' AND enabled=false) that check-pipeline-health.mjs
-- hard-fails on.

-- SOFT ON THE PRECONDITION. The CI database (scripts/ci/prepare-local-db.sh)
-- is a SCHEMA-ONLY snapshot plus a replay of newer migrations, so
-- admin_automations is EMPTY there and this slug does not exist. A hard P1 on
-- a missing registry row therefore aborts the whole replay rather than this
-- one file -- which is the repo-wide blast radius the "soft on preconditions,
-- hard on postconditions" rule exists to prevent, and it is how this file
-- first failed `Critical paths`. Where there is no row there is nothing to
-- re-arm, so the file says so and skips; where there IS one, every
-- postcondition below is hard.
--
-- The cron is scheduled inside the same guard on purpose: a job scheduled for
-- an automation with no registry row is exactly the "unregistered live job"
-- that sync_automations_to_cron() branch (a) reports and deliberately never
-- auto-kills.

DO $rearm$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.admin_automations WHERE slug = 'content_revision_prune') THEN
    RAISE NOTICE 'content_revision_prune has no registry row here (schema-only CI snapshot); nothing to re-arm, skipping';
    RETURN;
  END IF;

  UPDATE public.admin_automations
     SET action              = jsonb_set(action, '{command}',
                                 to_jsonb('SELECT public.run_content_revision_prune(5000, 21);'::text)),
         schedule            = '39 * * * *',
         enabled             = true,
         consecutive_failures = 0,
         last_run_status     = 'success',
         description         = 'Deletes system-actor content revisions older than 21 days, 5k per hour '
                               '(~32s measured; 50k needed ~320s and tripped the 120s pg_cron ceiling on '
                               '2026-12-17). Human and declared revisions are never pruned — they are the '
                               'record a revert reads.'
   WHERE slug = 'content_revision_prune';

  -- cron.schedule, not alter_job: the job row no longer exists.
  PERFORM cron.schedule(
    'content_revision_prune',
    '39 * * * *',
    'SELECT public.run_content_revision_prune(5000, 21);'
  );
END
$rearm$;

DO $verify$
DECLARE
  v_cron     text;
  v_reg      text;
  v_sched    text;
  v_enabled  boolean;
  v_fails    integer;
BEGIN
  SELECT action->>'command', enabled, consecutive_failures
    INTO v_reg, v_enabled, v_fails
    FROM public.admin_automations WHERE slug = 'content_revision_prune';

  IF v_reg IS NULL THEN
    RAISE NOTICE 'no content_revision_prune registry row; the re-arm was skipped, so there is nothing to assert';
    RETURN;
  END IF;
  IF v_reg NOT LIKE '%(5000, 21)%' THEN
    RAISE EXCEPTION 'P1 failed: registry command still carries the old batch: %', v_reg;
  END IF;

  -- The whole point of the file: a re-enabled rpc row with no cron job is
  -- on-but-unscheduled, which reads healthy and runs never.
  SELECT command, schedule INTO v_cron, v_sched
    FROM cron.job WHERE jobname = 'content_revision_prune';
  IF v_cron IS NULL THEN
    RAISE EXCEPTION 'P2 failed: registry re-enabled but no live cron job exists';
  END IF;
  IF v_cron IS DISTINCT FROM v_reg THEN
    RAISE EXCEPTION 'P2 failed: live cron and registry disagree: cron=% registry=%', v_cron, v_reg;
  END IF;
  IF v_sched IS DISTINCT FROM '39 * * * *' THEN
    RAISE EXCEPTION 'P2 failed: live cron schedule is % not hourly at :39', v_sched;
  END IF;

  -- Neither half of the pause may survive, and neither may be set alone.
  IF v_enabled IS NOT TRUE THEN
    RAISE EXCEPTION 'P3 failed: registry row still disabled';
  END IF;
  IF v_fails <> 0 THEN
    RAISE EXCEPTION 'P3 failed: consecutive_failures left at %, one failure from pausing again', v_fails;
  END IF;

  -- No check on the function body. A presence check against pg_get_functiondef()
  -- is what scripts/check-functiondef-asserts.mjs refuses: that call returns the
  -- body WITH its comments, so `LIKE '%actor_kind = ''system''%'` is satisfied by
  -- the prose explaining the predicate as readily as by the predicate. The claim
  -- is asserted over comment-stripped source in
  -- src/lib/__tests__/contentRevisionRetention.test.ts, and this file does not
  -- touch the function at all.
END
$verify$;
