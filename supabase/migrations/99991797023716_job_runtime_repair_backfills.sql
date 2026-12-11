-- Next family on the job runtime: repair and backfill workers.
--
--   logo_quality_repair              logo-quality-repair           every 5 minutes
--   marketplace_variant_backfill     marketplace-variant-backfill  every 10 minutes
--   outxout_official_dates_continue  outxout-official-dates        every 5 minutes  {"mode":"resume"}
--   outxout_official_dates_weekly    outxout-official-dates        Wednesdays       {"mode":"weekly"}
--
-- Measured since 2026-12-08: 2,786 runs, 93 partial, none error. All 93
-- partials are pg_cron startup timeouts, which the runtime does not change.
--
-- logo-quality-repair and outxout-official-dates gate on
-- requireInternalOrAdmin. marketplace-variant-backfill takes its own webhook
-- secret or else requireInternalOrAdmin. All accept the internal secret
-- job-runner sends.
--
-- Not adopted: review_jev. Its body carries the cron run's own run_id, read
-- from private.admin_automation_run_contexts inside a DO block, so it is not a
-- literal body and the adopt function refuses it. Moving it means passing the
-- runtime's run id instead, which is its own change.
--
-- ROLLBACK: select public.job_runtime_revert_automation('<slug>');

do $adopt$
declare
  r record;
  v_out text;
  v_adopted integer := 0;
begin
  for r in
    select * from (values
      ('logo_quality_repair',             'logo-quality-repair'),
      ('marketplace_variant_backfill',    'marketplace-variant-backfill'),
      ('outxout_official_dates_continue', 'outxout-official-dates'),
      ('outxout_official_dates_weekly',   'outxout-official-dates')
    ) as t(slug, fn)
  loop
    v_out := public.job_runtime_adopt_invoke_automation(r.slug, r.fn);
    raise notice '% -> %', r.slug, v_out;
    if v_out = 'adopted' then v_adopted := v_adopted + 1; end if;
  end loop;
  raise notice 'job runtime adopted % repair and backfill automation(s)', v_adopted;
end
$adopt$;

-- Postconditions over END STATE, so a re-run or a concurrent edit composes.
do $verify$
declare
  v_bad text;
begin
  -- P1: every adopted row is scheduled as an enqueue, keeps its rollback input
  -- and points at its function with an object body.
  select string_agg(a.slug, ', ') into v_bad
  from public.admin_automations a
  join (values
      ('logo_quality_repair',             'logo-quality-repair'),
      ('marketplace_variant_backfill',    'marketplace-variant-backfill'),
      ('outxout_official_dates_continue', 'outxout-official-dates'),
      ('outxout_official_dates_weekly',   'outxout-official-dates')
    ) as t(slug, fn) on t.slug = a.slug
  left join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
  where a.action ? 'job'
    and (
      a.action->>'command' <> 'select public.job_enqueue_automation(' || quote_literal(a.slug) || ')'
      or not (a.action ? 'legacy_command')
      or a.action->'job'->>'function' is distinct from t.fn
      or jsonb_typeof(a.action->'job'->'body') <> 'object'
      or (a.enabled and (j.jobid is null or j.command <> a.action->>'command'))
    );
  if v_bad is not null then
    raise exception 'P1 failed: repair and backfill automations not in their adopted state: %', v_bad;
  end if;

  -- P2: the two outxout jobs share a function and must keep their own mode.
  select string_agg(a.slug, ', ') into v_bad
  from public.admin_automations a
  where a.action ? 'job'
    and ((a.slug = 'outxout_official_dates_continue' and a.action->'job'->'body'->>'mode' is distinct from 'resume')
      or (a.slug = 'outxout_official_dates_weekly' and a.action->'job'->'body'->>'mode' is distinct from 'weekly'));
  if v_bad is not null then
    raise exception 'P2 failed: an outxout job lost its mode: %', v_bad;
  end if;
end
$verify$;
