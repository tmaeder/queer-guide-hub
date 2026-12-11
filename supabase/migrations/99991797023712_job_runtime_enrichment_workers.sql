-- Next family on the job runtime: the LLM and enrichment workers.
--
--   tag_enrichment_sweep          tag-enrichment-sweep            every 2 hours
--   tag_prose_pass                tag-enrichment-sweep            daily
--   personality_adult_links       personality-link-adult-profiles daily
--   personality_extract_from_bio  personality-extract-from-bio    daily
--   village_agentic_enrich        pipeline-enrich-village         daily
--   wf_enrich_country_stats       pipeline-enrich-country-stats   daily
--
-- Measured since 2026-12-08: 71 runs, none partial, none error. Every partial
-- in the week before came from the 2026-12-04..07 reaper incident.
--
-- Auth: tag-enrichment-sweep and personality-link-adult-profiles take their
-- webhook secret or else requireInternalOrAdmin; pipeline-enrich-village and
-- pipeline-enrich-country-stats take requireInternalOrAdmin. All accept the
-- internal secret job-runner sends. personality-extract-from-bio took ONLY the
-- webhook secret, so every adopted run would have answered 401; it now takes
-- the webhook secret or requireInternalOrAdmin, like its sibling, in the same
-- change.
--
-- Each keeps its command's own timeout. On the runtime a call that outlives it
-- closes 'partial', as a pg_net timeout did, so nothing about how a slow run
-- is recorded changes.
--
-- Not adopted: classify_new_content. Its command posts once per row of
-- unnest(ARRAY['venues','events','personalities','marketplace']) with the
-- table as the body, so it is four jobs, not one (and the adopt function
-- refuses its non-literal body).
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
      ('tag_enrichment_sweep',         'tag-enrichment-sweep'),
      ('tag_prose_pass',               'tag-enrichment-sweep'),
      ('personality_adult_links',      'personality-link-adult-profiles'),
      ('personality_extract_from_bio', 'personality-extract-from-bio'),
      ('village_agentic_enrich',       'pipeline-enrich-village'),
      ('wf_enrich_country_stats',      'pipeline-enrich-country-stats')
    ) as t(slug, fn)
  loop
    v_out := public.job_runtime_adopt_invoke_automation(r.slug, r.fn);
    raise notice '% -> %', r.slug, v_out;
    if v_out = 'adopted' then v_adopted := v_adopted + 1; end if;
  end loop;
  raise notice 'job runtime adopted % enrichment automation(s)', v_adopted;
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
      ('tag_enrichment_sweep',         'tag-enrichment-sweep'),
      ('tag_prose_pass',               'tag-enrichment-sweep'),
      ('personality_adult_links',      'personality-link-adult-profiles'),
      ('personality_extract_from_bio', 'personality-extract-from-bio'),
      ('village_agentic_enrich',       'pipeline-enrich-village'),
      ('wf_enrich_country_stats',      'pipeline-enrich-country-stats')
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
    raise exception 'P1 failed: enrichment automations not in their adopted state: %', v_bad;
  end if;

  -- P2: the two tag sweeps share a function and must keep distinct bodies;
  -- the prose pass is told its mode, the fill sweep is not.
  select string_agg(a.slug, ', ') into v_bad
  from public.admin_automations a
  where a.action ? 'job'
    and (
      (a.slug = 'tag_prose_pass' and a.action->'job'->'body'->>'mode' is distinct from 'prose')
      or (a.slug = 'tag_enrichment_sweep' and a.action->'job'->'body' ? 'mode')
    );
  if v_bad is not null then
    raise exception 'P2 failed: a tag sweep was adopted with the other sweep''s mode: %', v_bad;
  end if;
end
$verify$;
