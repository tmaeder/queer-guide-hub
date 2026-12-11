-- Next family on the job runtime: the truth engines, the jobs that re-verify
-- and enrich existing records.
--
--   event_liveness_checker   event-liveness-checker   every 2 hours
--   event_corroboration      event-corroboration      daily
--   city_factual_backfill    city-factual-backfill    daily
--   city_qid_gap_link        city-factual-backfill    every 10 minutes
--   city_corroboration       city-corroboration       daily
--   city_agentic_enrich      city-agentic-enrich      hourly
--   hotel_agentic_enrich     hotel-agentic-enrich     every 2 hours
--   hotel_liveness_checker   hotel-liveness-checker   daily
--   existence_deep_probe     existence-deep-probe     daily
--
-- Measured over the 14 days before this migration: 2,317 runs, 488 of them
-- closed 'partial' (outcome unknown, 21%), and recorded durations averaged
-- 4.7 to 6.0 hours for calls bounded at 2 to 4 minutes -- the reaper-lag shape
-- the earlier families had. existence_deep_probe closed partial on 8 of 14.
--
-- Every one of these functions accepts the internal secret when its own
-- webhook secret is absent (hasValidWebhookSecret, then requireInternalOrAdmin),
-- which is what job-runner sends. Every body is a jsonb literal and every
-- timeout (120 s to 240 s) is inside the runner's wait budget.
--
-- city_agentic_enrich keeps reading its voice lever from
-- admin_automations.conditions; adoption touches only action.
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
      ('event_liveness_checker', 'event-liveness-checker'),
      ('event_corroboration',    'event-corroboration'),
      ('city_factual_backfill',  'city-factual-backfill'),
      ('city_qid_gap_link',      'city-factual-backfill'),
      ('city_corroboration',     'city-corroboration'),
      ('city_agentic_enrich',    'city-agentic-enrich'),
      ('hotel_agentic_enrich',   'hotel-agentic-enrich'),
      ('hotel_liveness_checker', 'hotel-liveness-checker'),
      ('existence_deep_probe',   'existence-deep-probe')
    ) as t(slug, fn)
  loop
    v_out := public.job_runtime_adopt_invoke_automation(r.slug, r.fn);
    raise notice '% -> %', r.slug, v_out;
    if v_out = 'adopted' then v_adopted := v_adopted + 1; end if;
  end loop;
  raise notice 'job runtime adopted % truth engine automation(s)', v_adopted;
end
$adopt$;

-- Postconditions over END STATE, so a re-run or a concurrent edit composes.
do $verify$
declare
  v_bad text;
begin
  -- P1: each adopted engine is scheduled as an enqueue, keeps its rollback
  -- input, and calls the function it was adopted for.
  select string_agg(a.slug, ', ') into v_bad
  from public.admin_automations a
  join (values
      ('event_liveness_checker', 'event-liveness-checker'),
      ('event_corroboration',    'event-corroboration'),
      ('city_factual_backfill',  'city-factual-backfill'),
      ('city_qid_gap_link',      'city-factual-backfill'),
      ('city_corroboration',     'city-corroboration'),
      ('city_agentic_enrich',    'city-agentic-enrich'),
      ('hotel_agentic_enrich',   'hotel-agentic-enrich'),
      ('hotel_liveness_checker', 'hotel-liveness-checker'),
      ('existence_deep_probe',   'existence-deep-probe')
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
    raise exception 'P1 failed: truth engines not in their adopted state: %', v_bad;
  end if;
end
$verify$;
