-- Translation targets on the job runtime.
--
-- run_i18n_translation_dispatch (cron i18n_translation_dispatch, every 2
-- minutes) picked the 5 least recently run rows of i18n_translation_targets
-- and fired one net.http_post per target at translate-i18n-batch, with a 30s
-- pg_net timeout. run_i18n_translation_reap() then read each answer back out
-- of net._http_response by request id.
--
-- That timeout no longer fits the function. When the model answers with
-- unparseable text, translate-i18n-batch now splits the batch until the string
-- that breaks it stands alone (99991797071162 and translate-i18n-batch/batch.ts),
-- which can take up to about two minutes. pg_net gives up at 30s; the reaper
-- records that as partial and never resets consecutive_failures, so a target
-- that was repaired that way would keep reading as failing.
--
-- Now the dispatcher enqueues one runtime job per target. job-runner waits for
-- the answer (up to 150s) and a trigger on runtime_jobs writes the outcome to
-- the same columns the reaper used, so i18n_dispatch_signals() and
-- check-pipeline-health §20 read the same meanings:
--   succeeded -> last_status 2xx, consecutive_failures 0, last_success_at
--   failed    -> last_status (4xx stays a contract error), failures + 1
--   partial   -> not counted (the runner gave up waiting, or the lease ran out)
--
-- What changes besides transport:
--  * p_slots now caps the translation jobs OPEN at once, not the number fired
--    per tick. A target whose job is still open is not picked again, so a slow
--    target is never run twice in parallel.
--  * These jobs have no automation and no run row of their own; the target
--    row is their record. The i18n_translation_dispatch automation itself is
--    plain SQL now.
--  * Priority 150, below the default 100, so the every-minute scanners and the
--    DAG stepper are claimed first.
--  * The dispatcher no longer reads vault secrets: job-runner holds them.
--
-- The reaper still runs at the head of each dispatch, for pg_net requests
-- fired before this migration; a target with such a request is skipped until
-- it resolves. After that the reaper finds nothing to do.

alter table public.i18n_translation_targets
  add column if not exists last_job_id bigint;

comment on column public.i18n_translation_targets.last_job_id is
  'runtime_jobs.id of the most recent translation job for this target. The outcome trigger only writes to the target when this still matches.';

CREATE OR REPLACE FUNCTION public.run_i18n_translation_dispatch(p_slots integer DEFAULT 5)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_target record;
  v_count  int := 0;
  v_open   int;
  v_free   int;
  v_body   jsonb;
  v_job_id bigint;
BEGIN
  -- Resolves pg_net requests fired before the switch to the job runtime.
  PERFORM public.run_i18n_translation_reap();

  SELECT count(*) INTO v_open
  FROM public.runtime_jobs
  WHERE dedupe_key LIKE 'i18n_target:%' AND status IN ('queued', 'running');

  v_free := greatest(coalesce(p_slots, 5), 0) - v_open;
  IF v_free <= 0 THEN
    RETURN 0;
  END IF;

  FOR v_target IN
    SELECT t.* FROM public.i18n_translation_targets t
    WHERE t.enabled
      AND t.last_request_id IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.runtime_jobs j
        WHERE j.dedupe_key = 'i18n_target:' || t.id
          AND j.status IN ('queued', 'running')
      )
    ORDER BY t.last_run_at NULLS FIRST, t.priority, t.table_name, t.field, t.locale
    LIMIT v_free
  LOOP
    v_body := jsonb_build_object(
      'table',       v_target.table_name,
      'locale',      v_target.locale,
      'field',       v_target.field,
      'batch_limit', v_target.batch_limit
    );
    IF v_target.min_quality IS NOT NULL THEN
      v_body := v_body || jsonb_build_object('min_quality', v_target.min_quality);
    END IF;

    INSERT INTO public.runtime_jobs
      (kind, dedupe_key, payload, max_attempts, lease_seconds, priority)
    VALUES (
      'invoke_function',
      'i18n_target:' || v_target.id,
      jsonb_build_object(
        'function',       'translate-i18n-batch',
        'body',           v_body,
        'timeout_ms',     150000,
        'i18n_target_id', v_target.id
      ),
      1, 270, 150
    )
    ON CONFLICT (dedupe_key) WHERE status IN ('queued', 'running') AND dedupe_key IS NOT NULL
    DO NOTHING
    RETURNING id INTO v_job_id;

    CONTINUE WHEN v_job_id IS NULL;

    UPDATE public.i18n_translation_targets
       SET last_run_at = now(),
           last_job_id = v_job_id,
           -- The previous outcome is stale the moment a new job is queued.
           last_status = NULL
     WHERE id = v_target.id;

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END $function$;

CREATE OR REPLACE FUNCTION public.runtime_jobs_close_i18n_target()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_target uuid := (NEW.payload->>'i18n_target_id')::uuid;
  v_http   integer;
BEGIN
  IF NEW.result IS NOT NULL AND NEW.result->>'http_status' ~ '^[0-9]{3}$' THEN
    v_http := (NEW.result->>'http_status')::integer;
  END IF;

  IF NEW.status = 'succeeded' THEN
    UPDATE public.i18n_translation_targets
       SET last_status          = coalesce(v_http, 200),
           last_error           = NULL,
           last_success_at      = now(),
           last_resolved_at     = now(),
           consecutive_failures = 0
     WHERE id = v_target AND last_job_id = NEW.id;
  ELSIF NEW.status = 'failed' THEN
    UPDATE public.i18n_translation_targets
       SET last_status          = v_http,
           last_error           = left(coalesce(NEW.last_error, 'job failed'), 500),
           last_resolved_at     = now(),
           consecutive_failures = consecutive_failures + 1
     WHERE id = v_target AND last_job_id = NEW.id;
  ELSE
    UPDATE public.i18n_translation_targets
       SET last_status      = NULL,
           last_error       = left('job runtime: outcome unknown (partial, not counted as a failure): '
                                   || coalesce(NEW.last_error, ''), 500),
           last_resolved_at = now()
     WHERE id = v_target AND last_job_id = NEW.id;
  END IF;
  RETURN NULL;
END $function$;

REVOKE ALL ON FUNCTION public.runtime_jobs_close_i18n_target() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_runtime_jobs_close_i18n_target ON public.runtime_jobs;
CREATE TRIGGER trg_runtime_jobs_close_i18n_target
  AFTER UPDATE OF status ON public.runtime_jobs
  FOR EACH ROW
  WHEN (NEW.status IN ('succeeded', 'failed', 'partial')
        AND OLD.status IS DISTINCT FROM NEW.status
        AND NEW.payload ? 'i18n_target_id')
  EXECUTE FUNCTION public.runtime_jobs_close_i18n_target();

-- i18n_dispatch_signals: "unresolved" counted open pg_net requests only. It
-- now also counts open translation jobs. Exactly-once patch of the live body.
DO $patch$
DECLARE
  v_src  text := pg_get_functiondef('public.i18n_dispatch_signals()'::regprocedure);
  v_from text := 'SELECT count(*) FROM i18n_translation_targets WHERE last_request_id IS NOT NULL';
  v_to   text := 'SELECT count(*) FROM i18n_translation_targets t WHERE t.last_request_id IS NOT NULL'
               || ' OR EXISTS (SELECT 1 FROM runtime_jobs j WHERE j.dedupe_key = ''i18n_target:'' || t.id'
               || ' AND j.status IN (''queued'', ''running''))';
BEGIN
  IF position(v_to IN v_src) > 0 THEN
    RETURN;  -- already patched
  END IF;
  IF (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1 THEN
    RAISE EXCEPTION 'i18n_dispatch_signals: expected exactly one "unresolved" count to patch';
  END IF;
  EXECUTE replace(v_src, v_from, v_to);
END
$patch$;

DO $verify$
DECLARE
  v_src text;
BEGIN
  -- Comments stripped, so prose cannot satisfy or trip these checks.
  v_src := regexp_replace(pg_get_functiondef('public.run_i18n_translation_dispatch(integer)'::regprocedure),
                          '--[^' || chr(10) || ']*', '', 'g');
  IF position('net.http_post' IN v_src) > 0 THEN
    RAISE EXCEPTION 'run_i18n_translation_dispatch still posts through pg_net';
  END IF;
  IF position('''translate-i18n-batch''' IN v_src) = 0 OR position('i18n_target_id' IN v_src) = 0 THEN
    RAISE EXCEPTION 'run_i18n_translation_dispatch does not enqueue translation jobs';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_runtime_jobs_close_i18n_target'
      AND tgrelid = 'public.runtime_jobs'::regclass AND tgenabled <> 'D'
  ) THEN
    RAISE EXCEPTION 'trg_runtime_jobs_close_i18n_target is not attached';
  END IF;

  IF position('runtime_jobs j WHERE j.dedupe_key'
              IN regexp_replace(pg_get_functiondef('public.i18n_dispatch_signals()'::regprocedure),
                                '--[^' || chr(10) || ']*', '', 'g')) = 0 THEN
    RAISE EXCEPTION 'i18n_dispatch_signals does not count open translation jobs';
  END IF;
END
$verify$;
