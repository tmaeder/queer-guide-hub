-- refresh-source-reliability: read only the event stages it counts, then drop
-- the SET prefix.
--
-- The events CTE counted only stage='validate' and stage='source' rows but
-- read every ingestion_events row of the last 30 days (~306k of ~614k): a
-- parallel seq scan, 34.2 s standalone. Filtering on those two stages uses
-- idx_ingestion_events_stage_created_at: 15.7 s. A source with no validate or
-- source events now produces no events row instead of a row of NULL rates;
-- the LEFT JOIN + coalesce(…, 0) downstream gives the same 0 either way.
--
-- The quality half (pipeline_quality_distribution) filters ingestion_staging
-- on `enriched_data ? 'quality_score' and created_at > now() - 30 days`,
-- which ingestion_staging_quality_score_created_idx (99991798029814) serves.
--
-- The job ran p50 253 s, max 289 s. The cron command becomes the single
-- statement `SELECT public.refresh_source_reliability();`.
--
-- Patched in place from pg_get_functiondef; the anchor must match once.

do $patch$
declare
  v_src text;
  a1 constant text := E'    WHERE e.created_at > now() - interval \'30 days\'\n';
  b1 constant text := E'    WHERE e.created_at > now() - interval \'30 days\'\n'
    || E'      AND e.stage IN (\'validate\', \'source\')  -- the only stages counted\n';
  n int;
begin
  -- functiondef-assert-ok: anchor counts and the patched-marker checks must run on the same raw source that replace() rewrites and executes; stripping comments could make them disagree.
  select pg_get_functiondef('public.refresh_source_reliability()'::regprocedure) into v_src;
  if position('the only stages counted' in v_src) > 0 then
    raise notice 'refresh_source_reliability already patched; skipping';
    return;
  end if;
  n := (length(v_src) - length(replace(v_src, a1, ''))) / length(a1);
  if n <> 1 then raise exception 'refresh_source_reliability: anchor matched % times', n; end if;
  execute replace(v_src, a1, b1);
end
$patch$;

update public.admin_automations
   set action = jsonb_set(action, '{command}', to_jsonb('SELECT public.refresh_source_reliability();'::text)),
       updated_at = now()
 where coalesce(action->>'jobname', slug) = 'refresh-source-reliability'
   and action ? 'command'
   and action->>'command' ~* '^\s*set\s+statement_timeout';

do $apply$
declare v_jobid bigint;
begin
  select jobid into v_jobid from cron.job where jobname = 'refresh-source-reliability';
  if v_jobid is not null then
    perform cron.alter_job(v_jobid, command => 'SELECT public.refresh_source_reliability();');
  end if;
end
$apply$;

do $verify$
begin
  if position('the only stages counted'
              in (select prosrc from pg_proc where oid = 'public.refresh_source_reliability()'::regprocedure)) = 0 then
    raise exception 'refresh_source_reliability was not patched';
  end if;
  if exists (select 1 from cron.job where jobname = 'refresh-source-reliability' and command ~* '^\s*set\s') then
    raise exception 'refresh-source-reliability is still SET-prefixed';
  end if;
end
$verify$;
