-- Next family on the job runtime: edge automations that post straight from
-- cron with a raw net.http_post.
--
--   affiliate_conversions_sync    affiliate-conversions-sync   every 6 hours
--   amenity_truth_backfill        amenity-truth-backfill       every 3 hours
--   feedback_auto_dispatch        feedback-auto-dispatch       every 15 minutes
--   news_resanitize               pipeline-resanitize-news     every 5 minutes
--   queer_image_backfill_country  queer-imagery-backfill       hourly
--   staging_review_sweep          pipeline-review-gate         hourly
--   venue_description_backfill    venue-description-backfill   daily
--   worldbank_population_refresh  enrich-worldbank-population  weekly
--
-- These rows are registered as action.type 'edge' or 'edge_function'. They
-- carry no action.command: the call exists only in cron.job, and the
-- reconciler only manages commands for type 'cron', so run tracking never
-- wrapped them. Their run rows are pg_cron's "request queued" successes, not
-- what the function answered. Each row gets its cron command copied into
-- action.command, then the usual adopt function moves it to the runtime. A row
-- the adopt function skips gets the copied command removed again, so it is left
-- exactly as it was.
--
-- Measured 2026-12-11..12 in the edge logs, all eight answer 200 to their cron
-- calls (amenity-truth-backfill up to 68s, venue-description-backfill 41s).
-- Each function accepts the internal secret job-runner sends:
-- requireInternalOrAdmin, after the webhook secret where the function has one.
--
-- Left on cron, each for a reason that adoption would turn into a behaviour
-- change:
--   marketplace_translate_titles  15 of 16 calls in 24h end in a statement
--                                 timeout; on the runtime that is three failures
--                                 and an auto-pause within the hour.
--   queer_image_backfill          the city run: 18 of 19 cron calls time out the
--                                 same way. The country run is healthy.
--   venue_relevance_backfill      the cron sends X-Webhook-Secret, the function
--                                 accepts only the internal secret, so every run
--                                 is a 401. Adoption would start its paid
--                                 classifier calls again.
--   milestone_discovery           401 to its cron on 2026-12-07, same effect.
--   marketplace_categorize_weekly, marketplace_enrich_weekly,
--   marketplace_relevance_rescore_weekly
--                                 no request reaches the functions (no edge log
--                                 on their cron days), so these are not running
--                                 either.
--   news_keyword_alerts_daily/_weekly
--                                 the function is a stub that returns
--                                 processed: 0, and accepts only its own secret.
--
-- Undo with job_runtime_revert_automation(slug). It restores the raw command
-- into action.command, where the reconciler leaves it (type is not 'cron'), and
-- the cron job gets it wrapped in run tracking.

do $adopt$
declare
  r       record;
  v_cmd   text;
  v_out   text;
  v_added boolean;
  v_adopted integer := 0;
begin
  for r in
    select * from (values
      ('affiliate_conversions_sync',   'affiliate-conversions-sync'),
      ('amenity_truth_backfill',       'amenity-truth-backfill'),
      ('feedback_auto_dispatch',       'feedback-auto-dispatch'),
      ('news_resanitize',              'pipeline-resanitize-news'),
      ('queer_image_backfill_country', 'queer-imagery-backfill'),
      ('staging_review_sweep',         'pipeline-review-gate'),
      ('venue_description_backfill',   'venue-description-backfill'),
      ('worldbank_population_refresh', 'enrich-worldbank-population')
    ) as t(slug, fn)
  loop
    v_added := false;
    select j.command into v_cmd
    from public.admin_automations a
    join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
    where a.slug = r.slug
      and not (a.action ? 'job')
      and not (a.action ? 'command');
    if v_cmd is not null then
      update public.admin_automations
      set action = action || jsonb_build_object('command', v_cmd)
      where slug = r.slug;
      v_added := true;
    end if;

    v_out := public.job_runtime_adopt_invoke_automation(r.slug, r.fn);
    raise notice '% -> %', r.slug, v_out;
    if v_out = 'adopted' then
      v_adopted := v_adopted + 1;
    elsif v_added then
      update public.admin_automations
      set action = action - 'command'
      where slug = r.slug;
    end if;
  end loop;
  raise notice 'job runtime adopted % direct HTTP automation(s)', v_adopted;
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
      ('affiliate_conversions_sync',   'affiliate-conversions-sync'),
      ('amenity_truth_backfill',       'amenity-truth-backfill'),
      ('feedback_auto_dispatch',       'feedback-auto-dispatch'),
      ('news_resanitize',              'pipeline-resanitize-news'),
      ('queer_image_backfill_country', 'queer-imagery-backfill'),
      ('staging_review_sweep',         'pipeline-review-gate'),
      ('venue_description_backfill',   'venue-description-backfill'),
      ('worldbank_population_refresh', 'enrich-worldbank-population')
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
    raise exception 'P1 failed: direct HTTP automations not in their adopted state: %', v_bad;
  end if;

  -- P2: the rollback input is the call cron actually made. A legacy_command
  -- that is not a post to the job's own function cannot restore it.
  select string_agg(a.slug, ', ') into v_bad
  from public.admin_automations a
  where a.slug in ('affiliate_conversions_sync','amenity_truth_backfill','feedback_auto_dispatch',
                   'news_resanitize','queer_image_backfill_country','staging_review_sweep',
                   'venue_description_backfill','worldbank_population_refresh')
    and a.action ? 'job'
    and position('/functions/v1/' || (a.action->'job'->>'function') || ''''
                 in coalesce(a.action->>'legacy_command', '')) = 0;
  if v_bad is not null then
    raise exception 'P2 failed: legacy_command does not post to the job function in: %', v_bad;
  end if;

  -- P3: no left-out row was left half-changed. A row this migration skipped
  -- must not keep the command it copied without a job, or the registry would
  -- claim a call the cron does not make. (A later migration may adopt these
  -- rows on purpose, so "has a job" is not checked here.)
  select string_agg(a.slug, ', ') into v_bad
  from public.admin_automations a
  where a.slug in ('marketplace_translate_titles','queer_image_backfill','venue_relevance_backfill',
                   'milestone_discovery','marketplace_categorize_weekly','marketplace_enrich_weekly',
                   'marketplace_relevance_rescore_weekly','news_keyword_alerts_daily',
                   'news_keyword_alerts_weekly')
    and a.action->>'type' <> 'cron'
    and a.action ? 'command'
    and not (a.action ? 'job');
  if v_bad is not null then
    raise exception 'P3 failed: a skipped automation kept a copied command: %', v_bad;
  end if;
end
$verify$;
