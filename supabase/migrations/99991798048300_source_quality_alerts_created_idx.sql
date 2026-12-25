-- source-quality-alerts: index its 30-day window, then drop the SET prefix.
--
-- generate_source_quality_alerts() (daily 06:45 UTC) aggregates
-- enriched_data->>'quality_score' over the last 30 days of ingestion_staging.
-- That table has no plain created_at index, so the window seq-scanned all
-- ~308k rows (1.8 GB) to use ~75k: p50 267 s, max 300 s (its cap); the bare
-- aggregate exceeded 55 s standalone on 2026-12-23. A partial index on
-- created_at for rows that carry a quality_score turns it into a bitmap scan
-- of the recent slice (hypopg). Recent rows sit at the end of the heap, so the
-- pages read are mostly contiguous.
--
-- Building the index reads the table once and blocks writes to
-- ingestion_staging while it runs. Each attempt waits at most 5 s for the lock
-- (so it never queues readers behind it) and retries up to 60 times.
--
-- The cron command becomes the single statement
-- `SELECT public.generate_source_quality_alerts();`.

-- The build can outlast the 120 s default on a busy instance; set_config with
-- is_local=false in its own statement (a SET inside the DO would not re-arm
-- the running statement's timer).
select set_config('statement_timeout', '15min', false);

do $idx$
declare
  i int;
begin
  for i in 1..60 loop
    begin
      perform set_config('lock_timeout', '5s', true);
      create index if not exists ingestion_staging_quality_score_created_idx
        on public.ingestion_staging (created_at)
        where enriched_data ? 'quality_score';
      perform set_config('lock_timeout', '0', true);
      return;
    exception when lock_not_available then
      perform pg_sleep(2);
    end;
  end loop;
  raise exception 'ingestion_staging_quality_score_created_idx: lock not acquired after 60 attempts';
end
$idx$;

select set_config('statement_timeout', '120s', false);

update public.admin_automations
   set action = jsonb_set(action, '{command}', to_jsonb('SELECT public.generate_source_quality_alerts();'::text)),
       updated_at = now()
 where coalesce(action->>'jobname', slug) = 'source-quality-alerts'
   and action ? 'command'
   and action->>'command' ~* '^\s*set\s+statement_timeout';

do $apply$
declare v_jobid bigint;
begin
  select jobid into v_jobid from cron.job where jobname = 'source-quality-alerts';
  if v_jobid is not null then
    perform cron.alter_job(v_jobid, command => 'SELECT public.generate_source_quality_alerts();');
  end if;
end
$apply$;

do $verify$
begin
  if not exists (select 1 from pg_indexes where schemaname = 'public'
                 and indexname = 'ingestion_staging_quality_score_created_idx') then
    raise exception 'ingestion_staging_quality_score_created_idx missing';
  end if;
  if exists (select 1 from cron.job where jobname = 'source-quality-alerts' and command ~* '^\s*set\s') then
    raise exception 'source-quality-alerts is still SET-prefixed';
  end if;
end
$verify$;
