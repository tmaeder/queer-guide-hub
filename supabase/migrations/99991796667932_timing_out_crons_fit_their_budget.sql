-- Three crons that time out on nearly every run, so their work rolls back and
-- the CPU it took is wasted. Measured on prod 2026-12-07 (15h window):
--
--   source-quality-alerts                      5,35 * * * *  29 timeouts
--   marketplace-quality-completion-supervisor  8-59/10 * * * *  33 timeouts
--   refresh-source-reliability                 17 * * * *  8 timeouts
--
-- 1. generate_source_quality_alerts read the pipeline_quality_daily view TWICE
--    (recent and baseline CTEs). Each read scans 90 days of ingestion_staging
--    (1.8 GB) and decodes enriched_data per row. It needs 30 days, once.
--    Rewritten to aggregate those 30 days in one materialized pass, with the
--    same windows, the same thresholds and the same insert. Measured: over 290s
--    before (never finished), 35s after.
--
-- 2. The supervisor's description-recovery count de-TOASTs `description` on
--    all ~62k active listings: 27-69s on its own, which pushes the whole
--    function past 120s. A partial index would make it free, but it cannot be
--    built online inside a migration. The supervisor only flips other jobs'
--    schedules once their backlogs empty, so hourly is plenty, and it now gets
--    300s, which the measured statements fit in.
--
-- 3. refresh_source_reliability aggregates 30 days of ingestion_staging and
--    ingestion_events into per-source weights. Measured inside 290s. Its
--    signal is a 30-day aggregate, so daily is plenty; it gets 300s.
--
-- The registry is canonical (sync_automations_to_cron branch (c) and the
-- command-drift branch make it win), so registry rows and the live jobs are
-- updated together. Rows absent on a fresh or snapshot database are skipped.

CREATE OR REPLACE FUNCTION public.generate_source_quality_alerts()
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_count INT := 0;
  rec RECORD;
BEGIN
  FOR rec IN
    WITH daily AS MATERIALIZED (
      SELECT (date_trunc('day', created_at))::date AS day, entity_type, source_name,
             count(*)::int AS n,
             percentile_cont(0.50) WITHIN GROUP
               (ORDER BY (((enriched_data ->> 'quality_score')::numeric)::double precision)) AS score_p50
      FROM public.ingestion_staging
      WHERE enriched_data ? 'quality_score'
        AND created_at >= (CURRENT_DATE - INTERVAL '30 days')
      GROUP BY 1, 2, 3
    ),
    recent AS (
      SELECT entity_type, source_name,
             percentile_cont(0.50) WITHIN GROUP (ORDER BY score_p50) AS p50_recent,
             SUM(n)::int AS n_recent
      FROM daily
      WHERE day >= (CURRENT_DATE - INTERVAL '7 days')
      GROUP BY entity_type, source_name
      HAVING SUM(n) >= 50
    ),
    baseline AS (
      SELECT entity_type, source_name,
             percentile_cont(0.50) WITHIN GROUP (ORDER BY score_p50) AS p50_baseline,
             SUM(n)::int AS n_baseline
      FROM daily
      WHERE day >= (CURRENT_DATE - INTERVAL '30 days')
        AND day <  (CURRENT_DATE - INTERVAL '8 days')
      GROUP BY entity_type, source_name
      HAVING SUM(n) >= 50
    )
    SELECT rt.entity_type, rt.source_name, rt.p50_recent, b.p50_baseline,
           (b.p50_baseline - rt.p50_recent) AS drop_points,
           rt.n_recent, b.n_baseline
    FROM recent rt
    JOIN baseline b USING (entity_type, source_name)
    WHERE (b.p50_baseline - rt.p50_recent) >= 15
  LOOP
    INSERT INTO public.data_ops_alerts(alert_kind, severity, source_slug, detail, fingerprint)
    VALUES (
      'source_quality_drop',
      CASE WHEN rec.drop_points >= 25 THEN 'error' ELSE 'warn' END,
      rec.source_name,
      jsonb_build_object(
        'entity_type', rec.entity_type,
        'p50_recent', rec.p50_recent,
        'p50_baseline', rec.p50_baseline,
        'drop_points', rec.drop_points,
        'n_recent', rec.n_recent,
        'n_baseline', rec.n_baseline
      ),
      'qdrop:' || rec.source_name || ':' || rec.entity_type
        || ':' || to_char(date_trunc('week', now()), 'IYYY-IW')
    )
    ON CONFLICT (fingerprint) WHERE acked_at IS NULL DO NOTHING;
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END;
$function$;

do $jobs$
declare
  r record;
begin
  for r in
    select * from (values
      ('marketplace_quality_completion_supervisor', 'marketplace-quality-completion-supervisor',
       '8 * * * *',
       $c$SET statement_timeout='300s'; SELECT public.marketplace_quality_completion_supervisor();$c$),
      ('source_quality_alerts', 'source-quality-alerts',
       '35 3 * * *',
       $c$SET statement_timeout='300s'; SELECT public.generate_source_quality_alerts();$c$),
      ('refresh_source_reliability', 'refresh-source-reliability',
       '17 3 * * *',
       $c$SET statement_timeout='300s'; SELECT public.refresh_source_reliability();$c$)
    ) as v(slug, jobname, sched, cmd)
  loop
    update public.admin_automations
       set schedule = r.sched,
           action = jsonb_set(action, '{command}', to_jsonb(r.cmd))
     where slug = r.slug
       and (schedule is distinct from r.sched or action->>'command' is distinct from r.cmd);
    perform cron.alter_job(j.jobid, schedule => r.sched, command => r.cmd)
       from cron.job j
      where j.jobname = r.jobname
        and (j.schedule is distinct from r.sched or j.command is distinct from r.cmd);
  end loop;
end
$jobs$;

-- gate_snapshots_refresh: #6329's first draft moved it to every 30 min (live),
-- but check-trust-safety-gates.mjs treats a snapshot older than 30 min as
-- stale and falls back to a live call that times out under load. Measured:
-- snapshot 32-33 min old, gate failed. Every 20 min keeps it under ~22 min.
do $gate$
begin
  update public.admin_automations set schedule = '3-59/20 * * * *'
   where slug = 'gate_snapshots_refresh' and schedule is distinct from '3-59/20 * * * *';
  perform cron.alter_job(j.jobid, schedule => '3-59/20 * * * *')
     from cron.job j
    where j.jobname = 'gate_snapshots_refresh' and j.schedule is distinct from '3-59/20 * * * *';
end
$gate$;

do $verify$
declare v_bad int;
begin
  select count(*) into v_bad
    from (values
      ('marketplace_quality_completion_supervisor', 'marketplace-quality-completion-supervisor', '8 * * * *'),
      ('source_quality_alerts', 'source-quality-alerts', '35 3 * * *'),
      ('refresh_source_reliability', 'refresh-source-reliability', '17 3 * * *')
    ) as v(slug, jobname, sched)
    left join public.admin_automations a on a.slug = v.slug
    left join cron.job j on j.jobname = v.jobname
   where (a.slug is not null and (a.schedule is distinct from v.sched
                                  or a.action->>'command' not like 'SET statement_timeout=''300s''%'))
      or (j.jobid is not null and (j.schedule is distinct from v.sched
                                   or j.command not like 'SET statement_timeout=''300s''%'));
  if v_bad <> 0 then
    raise exception 'timing-out cron fix: % job(s) not updated', v_bad;
  end if;
end
$verify$;
