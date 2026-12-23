-- Translation targets: back off failing and empty targets; smaller tour batches.
--
-- run_i18n_translation_dispatch round-robins every enabled target by
-- last_run_at and never looks at its outcome. Measured 2026-12-22..23:
--   * 465 of 3,051 jobs failed, and no retry happens inside a job;
--   * tour_departures/description failed 170 of 172 times (every locale at
--     consecutive_failures 58..61): each call sent 50 descriptions of ~290
--     characters and the model could not answer inside the 30 s LLM timeout
--     ("translate failed: The signal has been aborted", HTTP 502);
--   * events/description, news_articles/title and marketplace_listings/title
--     failed 270 times on "canceling statement due to statement timeout"
--     (HTTP 500) in the pending-row query. That query is a separate fix; until
--     it lands these targets back off instead of failing every ~8 minutes;
--   * 1,537 of 2,572 successful jobs translated nothing.
--
-- next_run_at, set by the job-outcome trigger:
--   failed                         now() + min(2^consecutive_failures minutes, 24 h)
--   succeeded, nothing translated  now() + 6 h  (translated = 0 and model_calls = 0)
--   succeeded with work, partial   NULL (eligible again at once)
-- A success resets it, so a target that recovers is back within its backoff.
--
-- Rollback: drop the dispatcher predicate (anchor b2) and the trigger SETs.

alter table public.i18n_translation_targets add column if not exists next_run_at timestamptz;

comment on column public.i18n_translation_targets.next_run_at is
  'Earliest next dispatch. Set by runtime_jobs_close_i18n_target: exponential backoff on failure, 6 h after a run with nothing to translate.';

update public.i18n_translation_targets
   set batch_limit = 10
 where table_name = 'tour_departures' and field = 'description' and batch_limit > 10;

do $patch$
declare
  v_src text;
  a1 constant text := E'consecutive_failures = 0\n';
  b1 constant text := E'consecutive_failures = 0,\n'
    || E'           next_run_at          = CASE WHEN NEW.result->\'body\'->>\'translated\' = \'0\'\n'
    || E'                                        AND coalesce(NEW.result->\'body\'->>\'model_calls\', \'0\') = \'0\'\n'
    || E'                                       THEN now() + interval \'6 hours\' END\n';
  a2 constant text := E'consecutive_failures = consecutive_failures + 1\n';
  b2 constant text := E'consecutive_failures = consecutive_failures + 1,\n'
    || E'           next_run_at          = now() + least(interval \'1 minute\' * power(2, least(consecutive_failures + 1, 11)),\n'
    || E'                                                interval \'24 hours\')\n';
  n int;
begin
  -- functiondef-assert-ok: anchor counts and the patched-marker check must run on the same raw source that replace() rewrites and executes; stripping comments could make them disagree.
  select pg_get_functiondef('public.runtime_jobs_close_i18n_target()'::regprocedure) into v_src;
  if position('next_run_at' in v_src) = 0 then
    n := (length(v_src) - length(replace(v_src, a1, ''))) / length(a1);
    if n <> 1 then raise exception 'runtime_jobs_close_i18n_target: anchor a1 matched % times', n; end if;
    n := (length(v_src) - length(replace(v_src, a2, ''))) / length(a2);
    if n <> 1 then raise exception 'runtime_jobs_close_i18n_target: anchor a2 matched % times', n; end if;
    execute replace(replace(v_src, a1, b1), a2, b2);
  end if;
end
$patch$;

do $patch$
declare
  v_src text;
  a1 constant text := E'      AND t.last_request_id IS NULL\n';
  b1 constant text := E'      AND t.last_request_id IS NULL\n'
    || E'      AND (t.next_run_at IS NULL OR t.next_run_at <= now())\n';
  n int;
begin
  -- functiondef-assert-ok: anchor counts and the patched-marker check must run on the same raw source that replace() rewrites and executes; stripping comments could make them disagree.
  select pg_get_functiondef('public.run_i18n_translation_dispatch(integer)'::regprocedure) into v_src;
  if position('next_run_at' in v_src) = 0 then
    n := (length(v_src) - length(replace(v_src, a1, ''))) / length(a1);
    if n <> 1 then raise exception 'run_i18n_translation_dispatch: anchor matched % times', n; end if;
    execute replace(v_src, a1, b1);
  end if;
end
$patch$;

do $verify$
begin
  if position('next_run_at' in (select prosrc from pg_proc
       where oid = 'public.runtime_jobs_close_i18n_target()'::regprocedure)) = 0 then
    raise exception 'runtime_jobs_close_i18n_target was not patched';
  end if;
  if position('t.next_run_at' in (select prosrc from pg_proc
       where oid = 'public.run_i18n_translation_dispatch(integer)'::regprocedure)) = 0 then
    raise exception 'run_i18n_translation_dispatch was not patched';
  end if;
  if exists (select 1 from public.i18n_translation_targets
              where table_name = 'tour_departures' and field = 'description' and batch_limit > 10) then
    raise exception 'tour_departures description batch_limit still above 10';
  end if;
end
$verify$;
