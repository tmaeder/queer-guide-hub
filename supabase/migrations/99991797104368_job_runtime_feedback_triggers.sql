-- The three community_submissions feedback triggers on the job runtime.
--
--   trg_notify_feedback_autotriage  AFTER INSERT            -> feedback-autotriage
--   trg_notify_feedback_embed       AFTER INSERT OR UPDATE OF data -> feedback-embed
--   trg_auto_story_on_insert        AFTER INSERT            -> story-narrate
--
-- All three posted through pg_net and nothing read the answers.
--
-- feedback-embed has answered 401 to every trigger call. The trigger sends
-- only the anon key as a bearer, and the function requires the internal
-- secret or an admin (requireInternalOrAdmin). Measured 2026-12-12 over 24
-- hours: about 1,000 calls to feedback-embed, every one 401, and the only 200
-- was the nightly feedback_embed_sweep (03:41, already a runtime job), which
-- is why rows submitted before it had embeddings and the three api_error rows
-- submitted after it (08:29, 09:29) still do not.
--
-- The volume came from UPDATE OF data. 112 api_error rows recurred in those
-- 24 hours, each recurrence rewrites data (occurrence bookkeeping), and the
-- trigger posted whenever data changed at all. feedback-embed only embeds
-- title, description, message, service and function_name, so the trigger
-- now compares those five fields and skips the update when they are unchanged
-- and an embedding exists.
--
-- Each trigger enqueues a runtime job through job_enqueue_feedback(kind, ...):
--
--   triage  key 'feedback_triage:<id>'           one attempt, 120s
--   embed   key 'feedback_embed:<id>:<md5 text>' three attempts, 60s
--   story   key 'story_narrate:<story>:<id>'      one attempt, 90s
--
-- job-runner sends the internal secret, which all three targets accept
-- (story-narrate through requireAnyRole). The embed key carries a hash of
-- the embedded text, so an edit made while a job is open still gets its own
-- job, and repeated identical updates collapse into one. Triage and story
-- narration spend LLM calls and write, so they get one attempt; embedding is
-- idempotent and gets three. The nightly feedback_autotriage_sweep,
-- feedback_embed_sweep and feedback-story-titler-sweep still cover anything
-- this fast path misses.
--
-- auto_story_for_submission still runs inside the trigger, as before: only
-- the narration call moves.
--
-- The trigger functions stay SECURITY DEFINER: submitters write
-- community_submissions and have no access to runtime_jobs.
--
-- ROLLBACK: re-run the three definitions from
--   notify_feedback_autotriage  20260618000000_feedback_triage_automation.sql
--   notify_feedback_embed       00000000000000_baseline.sql
--   tg_auto_story_on_insert     99991792876519_story_narrate_trigger_internal_secret.sql
-- (each matched the live function body when this was written).

CREATE OR REPLACE FUNCTION public.job_enqueue_feedback(p_kind text, p_id uuid, p_key_suffix text DEFAULT NULL, p_story_id uuid DEFAULT NULL)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_id       bigint;
  v_key      text;
  v_function text;
  v_body     jsonb;
  v_timeout  int;
  v_attempts int;
BEGIN
  IF p_id IS NULL THEN
    RAISE EXCEPTION 'job_enqueue_feedback: id required' USING errcode = '22023';
  END IF;
  SELECT k.fn, k.timeout_ms, k.attempts
    INTO v_function, v_timeout, v_attempts
    FROM (VALUES
      ('triage', 'feedback-autotriage', 120000, 1),
      ('embed',  'feedback-embed',       60000, 3),
      ('story',  'story-narrate',        90000, 1)
    ) AS k(kind, fn, timeout_ms, attempts)
   WHERE k.kind = p_kind;
  IF v_function IS NULL THEN
    RAISE EXCEPTION 'job_enqueue_feedback: bad kind %', p_kind USING errcode = '22023';
  END IF;
  IF p_kind = 'story' THEN
    IF p_story_id IS NULL THEN
      RAISE EXCEPTION 'job_enqueue_feedback: story needs a story id' USING errcode = '22023';
    END IF;
    v_key := 'story_narrate:' || p_story_id || ':' || p_id;
    v_body := jsonb_build_object('story_id', p_story_id::text);
  ELSE
    v_key := CASE p_kind WHEN 'triage' THEN 'feedback_triage:' || p_id
                         ELSE 'feedback_embed:' || p_id || ':' || coalesce(p_key_suffix, '') END;
    v_body := jsonb_build_object('submission_ids', jsonb_build_array(p_id::text));
  END IF;

  INSERT INTO public.runtime_jobs (kind, dedupe_key, payload, max_attempts, lease_seconds, priority)
  VALUES (
    'invoke_function',
    v_key,
    jsonb_build_object('function', v_function, 'body', v_body, 'timeout_ms', v_timeout),
    v_attempts, (v_timeout / 1000) + 120, 100
  )
  ON CONFLICT (dedupe_key) WHERE status IN ('queued', 'running') AND dedupe_key IS NOT NULL
  DO NOTHING
  RETURNING id INTO v_id;
  RETURN v_id;
END $function$;

REVOKE ALL ON FUNCTION public.job_enqueue_feedback(text, uuid, text, uuid) FROM PUBLIC, anon, authenticated;

-- The text feedback-embed builds (buildText in feedback-embed/index.ts).
CREATE OR REPLACE FUNCTION public.feedback_embed_text(p_data jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  SELECT concat_ws(E'\n',
    CASE WHEN jsonb_typeof(p_data -> 'title') = 'string'         THEN nullif(p_data ->> 'title', '') END,
    CASE WHEN jsonb_typeof(p_data -> 'description') = 'string'   THEN nullif(p_data ->> 'description', '') END,
    CASE WHEN jsonb_typeof(p_data -> 'message') = 'string'       THEN nullif(p_data ->> 'message', '') END,
    CASE WHEN jsonb_typeof(p_data -> 'service') = 'string'       THEN nullif(p_data ->> 'service', '') END,
    CASE WHEN jsonb_typeof(p_data -> 'function_name') = 'string' THEN nullif(p_data ->> 'function_name', '') END)
$function$;

CREATE OR REPLACE FUNCTION public.notify_feedback_autotriage()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
BEGIN
  IF NEW.content_type NOT IN ('feedback','api_error') THEN
    RETURN NEW;
  END IF;
  PERFORM public.job_enqueue_feedback('triage', NEW.id);
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.notify_feedback_embed()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_text text;
BEGIN
  IF NEW.content_type NOT IN ('feedback','api_error') THEN
    RETURN NEW;
  END IF;
  v_text := public.feedback_embed_text(NEW.data);
  IF TG_OP = 'UPDATE'
     AND NEW.embedding IS NOT NULL
     AND public.feedback_embed_text(OLD.data) IS NOT DISTINCT FROM v_text THEN
    RETURN NEW;
  END IF;
  PERFORM public.job_enqueue_feedback('embed', NEW.id, md5(coalesce(v_text, '')));
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.tg_auto_story_on_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_story_id uuid;
begin
  if new.content_type <> 'feedback' then return new; end if;
  v_story_id := public.auto_story_for_submission(new.id);
  if v_story_id is not null then
    perform public.job_enqueue_feedback('story', new.id, null, v_story_id);
  end if;
  return new;
end; $function$;

DO $verify$
DECLARE
  v_fn text;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY['notify_feedback_autotriage', 'notify_feedback_embed', 'tg_auto_story_on_insert'] LOOP
    IF position('net.http_post' IN regexp_replace(pg_get_functiondef(('public.' || v_fn || '()')::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) > 0 THEN
      RAISE EXCEPTION '% still posts through pg_net', v_fn;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_trigger
       WHERE tgrelid = 'public.community_submissions'::regclass
         AND tgname IN ('trg_notify_feedback_autotriage', 'trg_notify_feedback_embed', 'trg_auto_story_on_insert')
         AND tgenabled <> 'D') <> 3 THEN
    RAISE EXCEPTION 'a feedback trigger is missing or disabled';
  END IF;
  IF public.feedback_embed_text('{"title":"a","message":"b","occurrence_count":4}'::jsonb) <> E'a\nb' THEN
    RAISE EXCEPTION 'feedback_embed_text does not match feedback-embed buildText';
  END IF;
END
$verify$;
