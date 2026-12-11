-- Next family on the job runtime: news post-processing.
--
--   news_podcast_text        pipeline-podcast-text    every 5 minutes
--   news_fulltext_backfill   news-fulltext-backfill   every 10 minutes
--   news_geo_link_sweep      geo-link-content         every 20 minutes
--   news_link_checker        news-link-checker        daily
--
-- Measured over the 14 days before this migration: 6,542 runs, 1,377 closed
-- 'partial'. 1,195 of those fall in 2026-12-04..07 and closed "no response
-- recorded": the reaper could not find the pg_net response, so the outcome
-- was lost. Since 12-08 the remaining partials are pg_cron startup timeouts
-- (57 of 1,077 news_podcast_text runs, 30 of 270 news_geo_link_sweep runs),
-- which the runtime does not change: the enqueue is still a cron job. What it
-- changes is that the outcome no longer depends on the reaper finding the
-- response.
--
-- Auth: pipeline-podcast-text, news-fulltext-backfill and news-link-checker
-- use requireInternalOrAdmin; geo-link-content accepts the service-role
-- bearer. job-runner sends both. Every body is a jsonb literal and every
-- timeout (60 s to 120 s) is inside the runner's wait budget.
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
      ('news_podcast_text',      'pipeline-podcast-text'),
      ('news_fulltext_backfill', 'news-fulltext-backfill'),
      ('news_geo_link_sweep',    'geo-link-content'),
      ('news_link_checker',      'news-link-checker')
    ) as t(slug, fn)
  loop
    v_out := public.job_runtime_adopt_invoke_automation(r.slug, r.fn);
    raise notice '% -> %', r.slug, v_out;
    if v_out = 'adopted' then v_adopted := v_adopted + 1; end if;
  end loop;
  raise notice 'job runtime adopted % news processing automation(s)', v_adopted;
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
      ('news_podcast_text',      'pipeline-podcast-text'),
      ('news_fulltext_backfill', 'news-fulltext-backfill'),
      ('news_geo_link_sweep',    'geo-link-content'),
      ('news_link_checker',      'news-link-checker')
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
    raise exception 'P1 failed: news processing automations not in their adopted state: %', v_bad;
  end if;
end
$verify$;
