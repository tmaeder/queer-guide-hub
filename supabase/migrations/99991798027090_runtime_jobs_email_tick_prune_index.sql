-- email_dispatch_tick: index the once-a-minute prune of its own finished jobs.
--
-- INSTANCE LOAD, measured on prod 2026-12-23 ~11:55 UTC. The instance is
-- CPU-starved (#7114: a 1e6-row generate_series took 5.8-7.1 s), so the cron
-- jobs were ranked by busy seconds over the last hour (cron.job_run_details).
-- email_dispatch_tick was first: 60 runs, 568 s, ~9 s each, every minute.
--
-- Profiling run_email_dispatch_tick() piece by piece (EXPLAIN ANALYZE BUFFERS):
--   registry loop + last success per automation     193 ms        585 blocks
--   last runtime job per slug (sampled, ~hourly)    3,212 ms   19,227 blocks
--   prune: delete from runtime_jobs
--     where dedupe_key like 'email\_tick:%'
--       and status = 'succeeded'
--       and finished_at < now() - interval '1 day'  7,788 ms  162,793 blocks
-- The prune runs EVERY minute and walks runtime_jobs_finished_idx over every
-- finished job of every kind (200k rows, 150 MB heap) to find the ~6.5k
-- email ticks. A partial index over just those rows serves it directly:
--   after: 85 ms, 15 blocks (dry run on prod, rolled back; build 2.6 s).
-- The predicate is the prune's own LIKE clause, byte for byte, so the planner
-- can prove it; change one and you must change the other.
--
-- No function body is touched. The ~hourly last-job probe (3.2 s) is left as
-- it is; it runs about four times an hour.
--
-- CREATE INDEX takes SHARE on runtime_jobs, which blocks job inserts/updates
-- for the build (~2.6 s measured). Acquire it with a short lock_timeout and
-- retry, so a busy queue makes this wait a little rather than queue every
-- writer behind it or abort db push.

do $index$
declare
  v_attempt int := 0;
  v_max     int := 20;
begin
  if to_regclass('public.runtime_jobs_email_tick_finished_idx') is not null then
    raise notice 'runtime_jobs_email_tick_finished_idx already exists';
    return;
  end if;

  loop
    v_attempt := v_attempt + 1;
    begin
      set local lock_timeout = '2s';
      create index runtime_jobs_email_tick_finished_idx
        on public.runtime_jobs (finished_at)
        where dedupe_key like 'email\_tick:%';
      raise notice 'runtime_jobs_email_tick_finished_idx built on attempt %', v_attempt;
      exit;
    exception when lock_not_available then
      if v_attempt >= v_max then
        raise exception 'could not take SHARE on runtime_jobs in % attempts; re-run the deploy', v_max;
      end if;
      perform pg_sleep(2);
    end;
  end loop;
  set local lock_timeout = '0';
end
$index$;

do $verify$
declare
  v_def text;
  v_fn  text := pg_get_functiondef('public.run_email_dispatch_tick()'::regprocedure);
begin
  select pg_get_indexdef(i.indexrelid) into v_def
    from pg_index i
   where i.indexrelid = to_regclass('public.runtime_jobs_email_tick_finished_idx')
     and i.indisvalid;

  -- P1: the index exists, is valid, and is the partial index over finished_at.
  if v_def is null
     or position('(finished_at)' in v_def) = 0
     or position('WHERE (dedupe_key ~~ ''email\_tick:%''::text)' in v_def) = 0 then
    raise exception 'P1 failed: runtime_jobs_email_tick_finished_idx is missing or not the expected definition: %', v_def;
  end if;

  -- P2: the prune still uses the clause the index predicate is proved from.
  if position('dedupe_key like ''email\_tick:%''' in v_fn) = 0
     or position('finished_at < now() - interval ''1 day''' in v_fn) = 0 then
    raise exception 'P2 failed: run_email_dispatch_tick no longer prunes with the indexed predicate';
  end if;
end
$verify$;
