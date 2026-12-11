-- Next family on the job runtime: internal ops and reference-data refreshes.
--
--   github_notifications_poller_5min  github-notifications-poller  every 15 minutes
--   shared_mobility_refresh           shared-mobility-refresh      every 5 minutes
--   feedback_story_titler_sweep       feedback-story-titler        daily
--   feedback_embed_sweep              feedback-embed               daily
--   feedback_autotriage_sweep         feedback-autotriage          daily
--   sync_supabase_advisors_hourly     sync-supabase-advisors       daily
--   tgeu_tmm_import                   import-tgeu-tmm              weekly
--   airport_service_refresh           airport-service-refresh      monthly
--
-- Measured since 2026-12-08: 1,496 runs, 55 partial and 1 error. All 55
-- partials are shared_mobility_refresh pg_cron startup timeouts, which the
-- runtime does not change: the enqueue is still a cron. The runtime records
-- each outcome from the function's own answer instead of from the pg_net
-- reaper.
--
-- Every body is a literal, so all eight go through the generic adopt
-- function. Each target's auth is checked by
-- _tests/job-runtime-targets-accept-internal-secret.test.ts.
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
      ('github_notifications_poller_5min', 'github-notifications-poller'),
      ('shared_mobility_refresh',          'shared-mobility-refresh'),
      ('feedback_story_titler_sweep',      'feedback-story-titler'),
      ('feedback_embed_sweep',             'feedback-embed'),
      ('feedback_autotriage_sweep',        'feedback-autotriage'),
      ('sync_supabase_advisors_hourly',    'sync-supabase-advisors'),
      ('tgeu_tmm_import',                  'import-tgeu-tmm'),
      ('airport_service_refresh',          'airport-service-refresh')
    ) as t(slug, fn)
  loop
    v_out := public.job_runtime_adopt_invoke_automation(r.slug, r.fn);
    raise notice '% -> %', r.slug, v_out;
    if v_out = 'adopted' then v_adopted := v_adopted + 1; end if;
  end loop;
  raise notice 'job runtime adopted % ops automation(s)', v_adopted;
end
$adopt$;

-- Postconditions over END STATE, so a re-run or a concurrent edit composes.
do $verify$
declare
  v_bad text;
begin
  select string_agg(a.slug, ', ') into v_bad
  from public.admin_automations a
  join (values
      ('github_notifications_poller_5min', 'github-notifications-poller'),
      ('shared_mobility_refresh',          'shared-mobility-refresh'),
      ('feedback_story_titler_sweep',      'feedback-story-titler'),
      ('feedback_embed_sweep',             'feedback-embed'),
      ('feedback_autotriage_sweep',        'feedback-autotriage'),
      ('sync_supabase_advisors_hourly',    'sync-supabase-advisors'),
      ('tgeu_tmm_import',                  'import-tgeu-tmm'),
      ('airport_service_refresh',          'airport-service-refresh')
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
    raise exception 'P1 failed: ops automations not in their adopted state: %', v_bad;
  end if;
end
$verify$;
