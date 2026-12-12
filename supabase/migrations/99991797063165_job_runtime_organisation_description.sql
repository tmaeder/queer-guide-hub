-- Last cron-HTTP family on the job runtime: organisation description cleanup.
--
--   organisation_description_pending    organisation-description-cleanup  every 5 minutes
--   organisation_description_editorial  organisation-description-cleanup  every 15 minutes
--
-- 99991797023709 left these two out because the function's source was not in
-- the repo. It is now (organisation-description-cleanup/index.ts) and gates on
-- requireInternalOrAdmin, so the internal secret job-runner sends is accepted.
--
-- Measured 2026-12-09..12: 1,152 runs, 3 partial (pg_cron startup timeouts),
-- no errors. The commands have the same shape as event_description_*: a
-- jsonb_build_object body of literals, a 60s timeout and a
-- "where exists(... enabled)" guard, which the enqueue replaces (it checks
-- enabled itself).
--
-- The editorial stage makes at most one model edit per batch and defers the
-- rest, with 25s + 20s model deadlines, so it fits inside the 60s timeout.
--
-- Undo with job_runtime_revert_automation(slug).

do $adopt$
declare
  r record;
  v_out text;
  v_adopted integer := 0;
begin
  for r in
    select * from (values
      ('organisation_description_pending',   'organisation-description-cleanup'),
      ('organisation_description_editorial', 'organisation-description-cleanup')
    ) as t(slug, fn)
  loop
    v_out := public.job_runtime_adopt_invoke_automation(r.slug, r.fn);
    raise notice '% -> %', r.slug, v_out;
    if v_out = 'adopted' then v_adopted := v_adopted + 1; end if;
  end loop;
  raise notice 'job runtime adopted % organisation description automation(s)', v_adopted;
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
      ('organisation_description_pending',   'organisation-description-cleanup'),
      ('organisation_description_editorial', 'organisation-description-cleanup')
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
    raise exception 'P1 failed: organisation description automations not in their adopted state: %', v_bad;
  end if;

  -- P2: each row keeps its own stage, and batch_size stays a number. Swapping
  -- the stages would send the 100-row batch to the stage that calls the model.
  select string_agg(a.slug, ', ') into v_bad
  from public.admin_automations a
  where a.slug in ('organisation_description_pending', 'organisation_description_editorial')
    and a.action ? 'job'
    and (
      a.action->'job'->'body'->>'stage'
        is distinct from substring(a.slug from 'organisation_description_(.*)')
      or jsonb_typeof(a.action->'job'->'body'->'batch_size') is distinct from 'number'
    );
  if v_bad is not null then
    raise exception 'P2 failed: wrong stage or non-numeric batch_size in: %', v_bad;
  end if;
end
$verify$;
