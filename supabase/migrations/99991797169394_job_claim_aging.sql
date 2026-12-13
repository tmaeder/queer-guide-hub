-- job_claim: let a waiting job's priority rise with its wait, so low-priority
-- jobs are not starved.
--
-- Measured on prod, 2026-12-13. job_claim hands out due jobs strictly by
-- (priority, id), at most 4 per call and 12 running at once. Over 24 h it
-- finished ~4,000 priority-10 jobs, ~4,500 priority-20 and ~6,400 priority-100,
-- and the stream of those never empties. So:
--   priority 150  translate-i18n-batch (one per i18n target): 5 jobs due since
--                 2026-12-12 21:04, none finished since then;
--   priority 200  backfill-venue-cities geocoding, enqueued by
--                 trg_venue_geocode / trg_event_geocode: 15 jobs due since
--                 03:49, none finished in 24 h.
-- check-pipeline-health reported "oldest due job has waited 51195s".
--
-- The claim now orders by an effective priority:
--   greatest(priority - whole minutes waited since run_after, least(priority, 11))
-- A job gains one step per minute it waits past its due time, so a
-- priority-200 job passes fresh priority-100 work after ~100 minutes. The
-- floor of 11 keeps aged jobs behind priority 10 (the every-minute scanners
-- and the DAG dispatcher), which keep their place; a priority-10 job's own
-- floor is 10. Ties fall back to priority, then id, as before.
--
-- The candidate set is unchanged (status = 'queued' and due), so the partial
-- index runtime_jobs_claim_idx (where status = 'queued') still serves the
-- filter; the queued set is tens of rows, so ordering by an expression costs
-- nothing measurable.
--
-- Patched in place from pg_get_functiondef with an exactly-once anchor, so
-- the rest of the body (lease expiry, pruning, running cap) is untouched.

do $patch$
declare
  v_def text;
  v_code text;
  v_from text := E'    where status = ''queued'' and run_after <= now()\n    order by priority, id\n';
  v_to text := E'    where status = ''queued'' and run_after <= now()\n'
    || E'    order by greatest(priority - floor(extract(epoch from now() - run_after) / 60)::integer,\n'
    || E'                      least(priority, 11)::integer),\n'
    || E'             priority, id\n';
  v_count int;
begin
  if to_regprocedure('public.job_claim(text,integer,integer)') is null then
    raise notice 'job_claim_aging: job_claim absent, skipped';
    return;
  end if;
  v_def := pg_get_functiondef('public.job_claim(text,integer,integer)'::regprocedure);
  v_code := regexp_replace(pg_get_functiondef('public.job_claim(text,integer,integer)'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');

  -- Already patched (re-run): nothing to do.
  if strpos(v_code, 'least(priority, 11)') > 0 then
    raise notice 'job_claim_aging: already patched';
    return;
  end if;

  v_count := (length(v_def) - length(replace(v_def, v_from, ''))) / length(v_from);
  if v_count <> 1 then
    raise exception 'job_claim_aging: claim ordering anchor found % times', v_count;
  end if;

  execute replace(v_def, v_from, v_to);
end
$patch$;

do $verify$
declare
  v_code text;
begin
  if to_regprocedure('public.job_claim(text,integer,integer)') is null then
    return;
  end if;
  v_code := regexp_replace(pg_get_functiondef('public.job_claim(text,integer,integer)'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');
  if strpos(v_code, 'greatest(priority - floor(extract(epoch from now() - run_after) / 60)::integer') = 0
     or strpos(v_code, 'least(priority, 11)::integer)') = 0
     or strpos(v_code, E'order by priority, id\n') > 0
     -- the rest of the claim must survive
     or strpos(v_code, 'pg_advisory_xact_lock') = 0
     or strpos(v_code, 'for update skip locked') = 0
     or strpos(v_code, 'lease expired before the worker reported') = 0 then
    raise exception 'job_claim_aging: patched claim not present in the live definition';
  end if;
end
$verify$;
