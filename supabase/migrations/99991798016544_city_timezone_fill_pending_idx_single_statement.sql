-- city_timezone_fill: index its work list, then drop the SET prefix.
--
-- The job runs every 2 h. Its backfill finished on 2026-12-23 02:43 UTC; since
-- then every run finds nothing yet took 21-38 s, because the selection
-- seq-scanned all ~21k cities and detoasted each row's enrichment_status jsonb
-- (65k buffers, 7.5 s on its own measured standalone). Only ~366 cities have no
-- timezone, so a partial index over exactly that predicate, in the job's ORDER
-- BY, turns the selection into an index scan (hypopg: cost ~100 vs a seq scan).
--
-- Backfill runs that do work (400 updates) took 98-133 s, over the 120 s
-- default; with the backlog gone, new work is a handful of cities per run.
-- The cron command becomes the single statement
-- `SELECT public.run_city_timezone_fill(400);`, so it can no longer stall
-- pg_cron's scheduler (libpq mode) the way a `SET ...; SELECT ...` command can.

create index if not exists cities_timezone_pending_idx
  on public.cities (seo_indexable desc, id)
  where duplicate_of_id is null
    and nullif(btrim(timezone), '') is null
    and latitude is not null
    and longitude is not null;

update public.admin_automations
   set action = jsonb_set(action, '{command}', to_jsonb('SELECT public.run_city_timezone_fill(400);'::text)),
       updated_at = now()
 where coalesce(action->>'jobname', slug) = 'city_timezone_fill'
   and action ? 'command'
   and action->>'command' ~* '^\s*set\s+statement_timeout';

do $apply$
declare v_jobid bigint;
begin
  select jobid into v_jobid from cron.job where jobname = 'city_timezone_fill';
  if v_jobid is not null then
    perform cron.alter_job(v_jobid, command => 'SELECT public.run_city_timezone_fill(400);');
  end if;
end
$apply$;

do $verify$
begin
  if not exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'cities_timezone_pending_idx') then
    raise exception 'cities_timezone_pending_idx missing';
  end if;
  if exists (select 1 from cron.job where jobname = 'city_timezone_fill' and command ~* '^\s*set\s') then
    raise exception 'city_timezone_fill is still SET-prefixed';
  end if;
end
$verify$;
