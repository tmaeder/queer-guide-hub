-- enqueue_workflow on the job runtime: the admin "run" button and any other
-- caller that still starts a workflow directly.
--
-- 99991797088162 moved the 22 cron workflow starts onto the runtime by
-- adopting each automation (job_workflow_start + action.job.workflow), and
-- added trg_runtime_jobs_close_workflow_run, which closes a workflow_runs row
-- when a runtime job whose payload carries workflow_run_id succeeds or fails.
-- enqueue_workflow itself still posted through pg_net, and its calls are:
-- admin_enqueue_workflow (the pipeline builder's run button) and any SQL that
-- starts a workflow outside cron. Those rows were still closed by
-- reap_stuck_workflow_runs matching pg_net request ids, which pg_net reissues.
--
-- enqueue_workflow keeps its signature, its concurrency check (-1) and its
-- workflow_runs row, and now enqueues a runtime job instead of posting:
--   * key 'workflow:<workflow_run_id>', one attempt, the same body and the
--     same timeout (timeout_seconds capped at 300s);
--   * payload.workflow_run_id, so the trigger above closes the row;
--   * priority 40 for an admin start, 100 otherwise;
--   * an automation run opened by admin_automation_run_begin in this backend
--     (the context row automation_http_post consumes) is carried on the job,
--     so job_finish closes it from the real answer; its summary gets job_id,
--     which keeps admin_automation_reap_runs away from it.
-- It returns the job id instead of the pg_net request id; the run button only
-- checks for an error. workflow_runs.invoke_request_id stays NULL for these
-- rows, so the reaper's request-id branch never matches them, and a start
-- with no answer is left to its stuck-row branch, as for adopted starts.
--
-- The functions a workflow can name are the same ones the adopted starts
-- call; 99991797088162 lists them for the internal-secret guard.
--
-- ROLLBACK: re-run enqueue_workflow from
-- 20260910163700_admin_automation_run_tracking.sql (it matched the live body).

CREATE OR REPLACE FUNCTION public.enqueue_workflow(p_workflow_name text, p_payload jsonb DEFAULT '{}'::jsonb, p_triggered_by text DEFAULT 'cron'::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_def record;
  v_running int;
  v_run_id uuid;
  v_triggered text;
  v_job_id bigint;
  v_timeout_ms int;
  v_context private.admin_automation_run_contexts%rowtype;
BEGIN
  SELECT id, name, edge_function, default_payload, max_concurrency, timeout_seconds
  INTO v_def
  FROM workflow_definitions
  WHERE name = p_workflow_name AND is_enabled = true;

  IF v_def.id IS NULL THEN
    RAISE EXCEPTION 'Workflow "%" not found or disabled', p_workflow_name;
  END IF;

  SELECT count(*) INTO v_running
  FROM workflow_runs
  WHERE workflow_name = p_workflow_name
    AND status = 'running'
    AND started_at > now() - make_interval(secs => COALESCE(v_def.timeout_seconds, 600) * 2);
  IF v_running >= COALESCE(v_def.max_concurrency, 1) THEN
    RETURN -1;
  END IF;

  v_triggered := CASE WHEN p_triggered_by IN ('cron','webhook','admin','api','system','db_trigger')
                      THEN p_triggered_by ELSE 'system' END;

  INSERT INTO workflow_runs
    (definition_id, workflow_name, queue_name, status, attempt, max_attempts,
     input_payload, queued_at, started_at, triggered_by, idempotency_key)
  VALUES
    (v_def.id, p_workflow_name, 'direct', 'running', 1, 1,
     COALESCE(v_def.default_payload, '{}'::jsonb) || p_payload, now(), now(), v_triggered,
     p_workflow_name || '-' || to_char(now(), 'YYYYMMDDHH24MISSMS'))
  RETURNING id INTO v_run_id;

  -- An automation run opened by admin_automation_run_begin in this backend.
  SELECT * INTO v_context
  FROM private.admin_automation_run_contexts c
  WHERE c.backend_pid = pg_backend_pid()
    AND c.created_at >= now() - interval '15 minutes'
    AND EXISTS (
      SELECT 1 FROM admin_automation_runs r
      WHERE r.id = c.run_id AND r.status = 'running' AND r.finished_at IS NULL
    )
  FOR UPDATE;

  v_timeout_ms := LEAST(COALESCE(v_def.timeout_seconds, 300), 300) * 1000;

  INSERT INTO runtime_jobs
    (kind, automation_run_id, dedupe_key, payload, max_attempts, lease_seconds, priority)
  VALUES (
    'invoke_function',
    v_context.run_id,
    'workflow:' || v_run_id,
    jsonb_build_object(
      'function',        v_def.edge_function,
      'body',            COALESCE(v_def.default_payload, '{}'::jsonb) || p_payload
                         || jsonb_build_object('workflow', p_workflow_name,
                                               'triggered_by', v_triggered,
                                               'workflow_run_id', v_run_id),
      'timeout_ms',      v_timeout_ms,
      'workflow_run_id', v_run_id
    ),
    1,
    v_timeout_ms / 1000 + 120,
    CASE WHEN v_triggered = 'admin' THEN 40 ELSE 100 END
  )
  RETURNING id INTO v_job_id;

  IF v_context.run_id IS NOT NULL THEN
    UPDATE admin_automation_runs
       SET summary = COALESCE(summary, '{}'::jsonb)
                     || jsonb_build_object('source', 'job_runtime', 'job_id', v_job_id,
                                           'function', v_def.edge_function,
                                           'workflow_run_id', v_run_id)
     WHERE id = v_context.run_id;

    IF v_context.remaining_requests <= 1 THEN
      DELETE FROM private.admin_automation_run_contexts
       WHERE backend_pid = v_context.backend_pid AND run_id = v_context.run_id;
    ELSE
      UPDATE private.admin_automation_run_contexts
         SET remaining_requests = remaining_requests - 1
       WHERE backend_pid = v_context.backend_pid AND run_id = v_context.run_id;
    END IF;
  END IF;

  RETURN v_job_id;
END;
$function$;

DO $verify$
BEGIN
  IF position('http_post' IN regexp_replace(pg_get_functiondef('public.enqueue_workflow(text,jsonb,text)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) > 0 THEN
    RAISE EXCEPTION 'enqueue_workflow still posts through pg_net';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger
                  WHERE tgname = 'trg_runtime_jobs_close_workflow_run'
                    AND tgrelid = 'public.runtime_jobs'::regclass AND tgenabled <> 'D') THEN
    RAISE EXCEPTION 'trg_runtime_jobs_close_workflow_run is missing: apply 99991797088162 first';
  END IF;
END
$verify$;
