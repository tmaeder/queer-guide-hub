-- Next family on the job runtime: images and logos.
--
--   marketplace_image_mirror     marketplace-image-mirror       every 5 minutes
--   marketplace_image_upscale    marketplace-image-upscale      hourly
--   image_phash_backfill         image-phash-backfill           hourly
--   venue_image_metadata         optimize-images-batch          hourly
--   enrich_logos_venues          enrich-logos                   hourly
--   enrich_logos_events          enrich-logos                   daily
--   enrich_logos_organizations   enrich-logos                   daily
--   enrich_logos_brands_mirror   marketplace-brand-logo-mirror  hourly
--   country_image_health         country-image-health           daily
--   backfill-cities-images       backfill-cities-images         daily
--
-- Measured 2026-11-27..12-11: 6,084 runs, 1,058 closed 'partial', 992 of them
-- in 2026-12-04..07, when the reaper recorded no response for most pg_net
-- requests and the outcome was lost. Since 12-08, 48 of 1,544 runs closed
-- partial. The gain is that an outcome no longer depends on the reaper.
--
-- Each function gates on requireInternalOrAdmin or requireAdmin, and both
-- accept the internal secret the runner sends. Every body is a jsonb literal
-- and every timeout (55 s to 250 s) is inside the runner's wait budget.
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
      ('marketplace_image_mirror',   'marketplace-image-mirror'),
      ('marketplace_image_upscale',  'marketplace-image-upscale'),
      ('image_phash_backfill',       'image-phash-backfill'),
      ('venue_image_metadata',       'optimize-images-batch'),
      ('enrich_logos_venues',        'enrich-logos'),
      ('enrich_logos_events',        'enrich-logos'),
      ('enrich_logos_organizations', 'enrich-logos'),
      ('enrich_logos_brands_mirror', 'marketplace-brand-logo-mirror'),
      ('country_image_health',       'country-image-health'),
      ('backfill-cities-images',     'backfill-cities-images')
    ) as t(slug, fn)
  loop
    v_out := public.job_runtime_adopt_invoke_automation(r.slug, r.fn);
    raise notice '% -> %', r.slug, v_out;
    if v_out = 'adopted' then v_adopted := v_adopted + 1; end if;
  end loop;
  raise notice 'job runtime adopted % image and logo automation(s)', v_adopted;
end
$adopt$;

-- Postconditions over END STATE, so a re-run or a concurrent edit composes.
do $verify$
declare
  v_bad text;
begin
  -- P1: each adopted automation is scheduled as an enqueue, keeps its rollback
  -- input, and calls the function it was adopted for.
  select string_agg(a.slug, ', ') into v_bad
  from public.admin_automations a
  join (values
      ('marketplace_image_mirror',   'marketplace-image-mirror'),
      ('marketplace_image_upscale',  'marketplace-image-upscale'),
      ('image_phash_backfill',       'image-phash-backfill'),
      ('venue_image_metadata',       'optimize-images-batch'),
      ('enrich_logos_venues',        'enrich-logos'),
      ('enrich_logos_events',        'enrich-logos'),
      ('enrich_logos_organizations', 'enrich-logos'),
      ('enrich_logos_brands_mirror', 'marketplace-brand-logo-mirror'),
      ('country_image_health',       'country-image-health'),
      ('backfill-cities-images',     'backfill-cities-images')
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
    raise exception 'P1 failed: image and logo automations not in their adopted state: %', v_bad;
  end if;
end
$verify$;
