-- Next family on the job runtime: link and source checkers.
--
--   venue_url_checker          venue-url-checker          every 20 minutes
--   marketplace_link_checker   marketplace-link-checker   hourly
--   refresh_watched_urls       refresh-watched-urls       every 15 minutes
--   personality_refresh        personality-refresh        every 30 minutes
--   personality_source_verify  personality-source-verify  every 30 minutes
--
-- Measured 2026-11-27..12-11: 3,931 runs. 698 closed "no response recorded"
-- in 2026-12-04..07, when the reaper could not match most pg_net responses
-- and the outcome was lost. Since 12-08, 7 of 1,080 runs closed partial.
-- marketplace_link_checker also returned HTTP 500 on 14 of its 90 runs since
-- 12-08; those are real failures, already counted, and still will be.
--
-- Auth: four of the five gate on requireInternalOrAdmin. refresh-watched-urls
-- has no gate at all (verify_jwt = false), so it accepts the runner as it
-- accepts anyone; that exposure is unchanged here and tracked separately.
-- Every body is a jsonb literal and every timeout (55 s to 150 s) is inside
-- the runner's wait budget.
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
      ('venue_url_checker',         'venue-url-checker'),
      ('marketplace_link_checker',  'marketplace-link-checker'),
      ('refresh_watched_urls',      'refresh-watched-urls'),
      ('personality_refresh',       'personality-refresh'),
      ('personality_source_verify', 'personality-source-verify')
    ) as t(slug, fn)
  loop
    v_out := public.job_runtime_adopt_invoke_automation(r.slug, r.fn);
    raise notice '% -> %', r.slug, v_out;
    if v_out = 'adopted' then v_adopted := v_adopted + 1; end if;
  end loop;
  raise notice 'job runtime adopted % link and source checker(s)', v_adopted;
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
      ('venue_url_checker',         'venue-url-checker'),
      ('marketplace_link_checker',  'marketplace-link-checker'),
      ('refresh_watched_urls',      'refresh-watched-urls'),
      ('personality_refresh',       'personality-refresh'),
      ('personality_source_verify', 'personality-source-verify')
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
    raise exception 'P1 failed: link and source checkers not in their adopted state: %', v_bad;
  end if;
end
$verify$;
