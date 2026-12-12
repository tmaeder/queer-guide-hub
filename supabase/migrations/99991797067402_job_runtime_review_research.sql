-- Next on the job runtime: the two other review workers, every 5 minutes.
--
--   review_research       review-research        body {"batch":4}
--   review_city_identity  review-city-identity   body {"batch":12,"resolve":3}
--
-- Both crons are DO blocks that open their own run row with
-- admin_automation_run_begin and post once. The registry rows carry no
-- action.command (the call exists only in cron.job), so this is a hand
-- adoption from the live cron command, refused unless it is the expected
-- single post to the expected function with the expected body values.
--
-- review_research passed its run row's id in the body, and review-research
-- closes that row itself through record_admin_review_research_run. With no run
-- id that RPC inserts a second row, so review-research now reads the id from
-- job-runner's X-Automation-Run-Id header (review-automation/run-id.ts, as
-- review_jev does). job_finish closes a run row only while finished_at is
-- null, so the function's own status and counts are kept.
--
-- review_city_identity does not record its own row; job_finish closes it from
-- the response. Measured 2026-12-05..12: 533 of 2,016 runs closed partial and
-- the average run row stayed open 5.5 hours, because the outcome came from the
-- pg_net reaper. review_research: 3 partial of 2,016.
--
-- Both functions gate on requireInternalOrAdmin.
--
-- ROLLBACK: select public.job_runtime_revert_automation('review_research');
--           select public.job_runtime_revert_automation('review_city_identity');

do $adopt$
declare
  r       record;
  a       record;
  v_cmd   text;
  v_new   text;
  v_tmo   text;
  v_jobid bigint;
begin
  for r in
    select * from (values
      ('review_research', 'review-research',
       jsonb_build_object('batch', 4), array['''batch'',4', '''run_id'',v_run_id']),
      ('review_city_identity', 'review-city-identity',
       jsonb_build_object('batch', 12, 'resolve', 3), array['''batch'',12', '''resolve'',3'])
    ) as t(slug, fn, body, needles)
  loop
    select id, slug, action into a from public.admin_automations where slug = r.slug;
    if a.id is null then
      raise notice '%: no registry row', r.slug;
      continue;
    end if;
    if a.action ? 'job' then
      raise notice '%: already on the job runtime', r.slug;
      continue;
    end if;
    select jobid, command into v_jobid, v_cmd
    from cron.job where jobname = coalesce(a.action->>'jobname', a.slug);
    v_cmd := coalesce(a.action->>'command', v_cmd, '');
    if position('/functions/v1/' || r.fn || '''' in v_cmd) = 0
       or exists (select 1 from unnest(r.needles) n where position(n in v_cmd) = 0)
       or (length(v_cmd) - length(replace(lower(v_cmd), 'http_post', ''))) / length('http_post') <> 1 then
      raise notice '%: command is not the expected single dispatch; not adopted', r.slug;
      continue;
    end if;
    v_tmo := substring(v_cmd from $re$timeout_milliseconds\s*:=\s*([0-9]+)$re$);
    v_new := 'select public.job_enqueue_automation(' || quote_literal(a.slug) || ')';

    update public.admin_automations
    set action = action || jsonb_build_object(
          'legacy_command', v_cmd,
          'command', v_new,
          'job', jsonb_build_object(
            'kind', 'invoke_function',
            'function', r.fn,
            'body', r.body,
            'timeout_ms', coalesce(v_tmo::integer, 240000)))
    where id = a.id;

    if v_jobid is not null then
      perform cron.alter_job(v_jobid, command => v_new);
    end if;
    raise notice '%: adopted', r.slug;
  end loop;
end
$adopt$;

do $verify$
declare
  v_bad text;
begin
  -- P1: adopted state. The body never carries a run_id: on the runtime it
  -- arrives in the header, and a literal one would close another run's row.
  select string_agg(a.slug, ', ') into v_bad
  from public.admin_automations a
  join (values ('review_research', 'review-research'),
               ('review_city_identity', 'review-city-identity')) as t(slug, fn)
    on t.slug = a.slug
  left join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
  where a.action ? 'job'
    and (
      a.action->>'command' <> 'select public.job_enqueue_automation(' || quote_literal(a.slug) || ')'
      or not (a.action ? 'legacy_command')
      or position('/functions/v1/' || t.fn || '''' in a.action->>'legacy_command') = 0
      or a.action->'job'->>'function' is distinct from t.fn
      or a.action->'job'->'body' ? 'run_id'
      or jsonb_typeof(a.action->'job'->'body'->'batch') is distinct from 'number'
      or (a.enabled and (j.jobid is null or j.command <> a.action->>'command'))
    );
  if v_bad is not null then
    raise exception 'P1 failed: review workers not in their adopted state: %', v_bad;
  end if;
end
$verify$;
