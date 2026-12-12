-- The workflow starts on the job runtime (decided 2026-12-12): the 22 cron jobs
-- that call enqueue_workflow(), i.e. every pipeline-executor DAG start (news,
-- events, venues, hotels, cities, countries, tags, personalities, marketplace,
-- social media, queer connect) and the other workflow-registered functions.
--
-- enqueue_workflow() does three things per firing: it returns -1 when the
-- workflow already has max_concurrency runs going, inserts a workflow_runs row,
-- and posts to the workflow's edge function with that row's id in the body.
-- The workflow_runs row is then closed by reap_stuck_workflow_runs(), which
-- matches the row's invoke_request_id to the pg_net response.
--
-- On the runtime:
--   * job_workflow_start(workflow, payload) does the first two steps without the
--     post and returns the call to make. job_enqueue_automation calls it only
--     after the runtime_jobs row is accepted, so a firing skipped because the
--     previous one is still open never creates a workflow_runs row, and a
--     workflow at its concurrency limit drops the job (no job, no run row, the
--     same as enqueue_workflow returning -1 to a cron that posts nothing).
--   * job-runner makes the call and waits for the answer, as for every job.
--   * trg_runtime_jobs_close_workflow_run closes the workflow_runs row from the
--     job's outcome: succeeded -> completed, failed -> failed. A partial job (no
--     answer) leaves the row to the existing time-based reaper, as a lost pg_net
--     response does today.
--   * invoke_request_id stays NULL on these rows, so the response-matching arm
--     of reap_stuck_workflow_runs never touches them.
--
-- job_enqueue_automation is patched, not restated: one block is inserted
-- before a comment that occurs exactly once in its body.
--
-- What this does not change: a pipeline-executor start returning 200 still
-- says only that the DAG was started. Whether it finished is in
-- pipeline_runs/node_states, driven by workflow_dispatcher_1min (already on
-- the runtime).
--
-- Each payload below is the one the live cron passes today, read from
-- cron.job on 2026-12-12. Adoption is refused unless the live command calls
-- enqueue_workflow exactly once, for that workflow, and posts nothing else.
-- The job's timeout is least(timeout_seconds, 300) s, as enqueue_workflow sets
-- for pg_net.
--
-- ROLLBACK, per slug: select public.job_runtime_revert_automation('<slug>');

-- 1. Start a workflow run without posting.
create or replace function public.job_workflow_start(p_workflow text, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_def     record;
  v_running integer;
  v_run_id  uuid;
  v_body    jsonb;
begin
  select id, name, edge_function, default_payload, max_concurrency, timeout_seconds
  into v_def
  from public.workflow_definitions
  where name = p_workflow and is_enabled = true;

  if v_def.id is null then
    raise exception 'Workflow "%" not found or disabled', p_workflow;
  end if;

  select count(*) into v_running
  from public.workflow_runs
  where workflow_name = p_workflow
    and status = 'running'
    and started_at > now() - make_interval(secs => coalesce(v_def.timeout_seconds, 600) * 2);
  if v_running >= coalesce(v_def.max_concurrency, 1) then
    return null;
  end if;

  insert into public.workflow_runs
    (definition_id, workflow_name, queue_name, status, attempt, max_attempts,
     input_payload, queued_at, started_at, triggered_by, idempotency_key)
  values
    (v_def.id, p_workflow, 'direct', 'running', 1, 1,
     coalesce(v_def.default_payload, '{}'::jsonb) || coalesce(p_payload, '{}'::jsonb),
     now(), now(), 'cron',
     p_workflow || '-' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'))
  returning id into v_run_id;

  v_body := coalesce(v_def.default_payload, '{}'::jsonb) || coalesce(p_payload, '{}'::jsonb)
            || jsonb_build_object('workflow', p_workflow,
                                  'triggered_by', 'cron',
                                  'workflow_run_id', v_run_id);

  return jsonb_build_object(
    'function', v_def.edge_function,
    'body', v_body,
    'workflow_run_id', v_run_id);
end;
$$;
revoke all on function public.job_workflow_start(text, jsonb) from public, anon, authenticated;
grant execute on function public.job_workflow_start(text, jsonb) to service_role;

-- 2. job_enqueue_automation: start the workflow run once the job is accepted.
do $patch$
declare
  v_src    text;
  v_anchor text := '  -- ''job_id'' in the summary is what keeps admin_automation_reap_runs from';
  v_block  text := $blk$  -- A workflow start (action.job.workflow) creates its workflow_runs row only
  -- now that the job is accepted. At the workflow's concurrency limit the job
  -- is dropped: no job and no run row, as enqueue_workflow returning -1.
  if v_spec ? 'workflow' then
    v_extra := public.job_workflow_start(v_spec->>'workflow', v_body);
    if v_extra is null then
      delete from public.runtime_jobs where id = v_job_id;
      return null;
    end if;
    update public.runtime_jobs
    set payload = payload || jsonb_build_object(
          'function', v_extra->>'function',
          'body', v_extra->'body',
          'workflow_run_id', v_extra->>'workflow_run_id')
    where id = v_job_id;
  end if;

$blk$;
begin
  -- functiondef-assert-ok: the patch anchor is a comment line in
  -- job_enqueue_automation, so the anchor count and the replace must read the
  -- raw definition. Every other check in this file strips comments first.
  v_src := pg_get_functiondef('public.job_enqueue_automation(text)'::regprocedure);
  if position('public.job_workflow_start(' in
              regexp_replace(v_src, '--[^' || chr(10) || ']*', '', 'g')) > 0 then
    raise notice 'job_enqueue_automation already starts workflows';
  else
    if (length(v_src) - length(replace(v_src, v_anchor, ''))) / length(v_anchor) <> 1 then
      raise exception 'job_enqueue_automation: anchor not found exactly once; not patched';
    end if;
    execute replace(v_src, v_anchor, v_block || v_anchor);
  end if;
end
$patch$;

-- 3. Close the workflow_runs row from the job's outcome.
create or replace function public.job_runtime_close_workflow_run()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.workflow_runs r
  set status = case when new.status = 'succeeded' then 'completed' else 'failed' end,
      error_message = case when new.status = 'succeeded' then r.error_message
                           else coalesce(left(new.last_error, 2000), 'job runtime: call failed') end,
      output_result = case when new.status = 'succeeded' then new.result else r.output_result end,
      completed_at = now(),
      duration_ms = (extract(epoch from (now() - r.started_at)) * 1000)::integer,
      updated_at = now()
  where r.id = (new.payload->>'workflow_run_id')::uuid
    and r.status = 'running';
  return null;
end;
$$;
revoke all on function public.job_runtime_close_workflow_run() from public, anon, authenticated;

drop trigger if exists trg_runtime_jobs_close_workflow_run on public.runtime_jobs;
create trigger trg_runtime_jobs_close_workflow_run
  after update of status on public.runtime_jobs
  for each row
  when (new.payload ? 'workflow_run_id'
        and new.status in ('succeeded', 'failed')
        and old.status is distinct from new.status)
  execute function public.job_runtime_close_workflow_run();

-- 4. Adopt the 22 workflow starts. (slug, function, workflow, payload)
do $adopt$
declare
  r        record;
  a        record;
  v_cmd    text;
  v_new    text;
  v_jobid  bigint;
  v_def    record;
  v_adopted integer := 0;
begin
  for r in
    select * from (values
      ('milestone_source_health',        'milestone-source-health',           'milestone-source-health',  '{"limit":75}'),
      ('pipeline_city_ingestion',        'pipeline-executor',                 'pipeline-executor',        '{"action":"start","pipeline_name":"city-ingestion"}'),
      ('pipeline_country_ingestion',     'pipeline-executor',                 'pipeline-executor',        '{"action":"start","pipeline_name":"country-ingestion"}'),
      ('pipeline_event_ingestion',       'pipeline-executor',                 'pipeline-executor',        '{"action":"start","pipeline_name":"events-ingestion-bulletproof","triggered_by":"cron"}'),
      ('pipeline_hotel_ingestion',       'pipeline-executor',                 'pipeline-executor',        '{"action":"start","pipeline_name":"hotel-ingestion-pipeline","triggered_by":"cron"}'),
      ('pipeline_personality_ingestion', 'pipeline-executor',                 'personality-pipeline',     '{"action":"start","pipeline_name":"personality-ingestion","triggered_by":"cron"}'),
      ('pipeline_queer_connect_weekly',  'pipeline-executor',                 'pipeline-executor',        '{"action":"start","pipeline_name":"queer-connect-weekly","triggered_by":"cron"}'),
      ('pipeline_tags_ingestion',        'pipeline-executor',                 'pipeline-executor',        '{"action":"start","pipeline_name":"tags-ingestion","context":{"reliability_pilot":true,"fast_step_wake":true},"triggered_by":"cron"}'),
      ('pipeline_venue_ingestion',       'pipeline-executor',                 'pipeline-executor',        '{"action":"start","pipeline_name":"venue-ingestion-unified","triggered_by":"cron"}'),
      ('wf_classify_personhood',         'pipeline-classify-personhood',      'classify-personhood',      '{"batch_limit":15,"triggered_by":"cron"}'),
      ('wf_enrich_country_editorial',    'pipeline-enrich-country-editorial', 'enrich-country-editorial', '{"batch_size":20,"triggered_by":"cron"}'),
      ('wf_geo_link_content',            'geo-link-content',                  'geo-link-content',         '{"batch_all":true,"batch_limit":200}'),
      ('wf_import_ilga_data',            'import-ilga-data',                  'import-ilga-data',         '{"batchSize":10,"scheduled":true}'),
      ('wf_marketplace_fx_sync',         'marketplace-fx-sync',               'marketplace-fx-sync',      '{}'),
      ('wf_marketplace_ingestion',       'pipeline-executor',                 'marketplace-ingestion',    '{"action":"start","pipeline_name":"marketplace-ingestion","triggered_by":"cron"}'),
      ('wf_marketplace_sync_merchants',  'marketplace-sync-merchants',        'marketplace-sync-merchants', '{"limit":6}'),
      ('wf_news_pipeline',               'pipeline-executor',                 'news-pipeline',            '{"automated":true}'),
      ('wf_scrape_events_daily',         'scrape-web-sources',                'scrape-events-daily',      '{}'),
      ('wf_scrape_web_sources',          'scrape-web-sources',                'scrape-web-sources',       '{}'),
      ('wf_social_media_ingestion',      'pipeline-executor',                 'social-media-ingestion',   '{"action":"start","pipeline_name":"social-media-ingestion","triggered_by":"cron"}'),
      ('wf_validate_links_recheck',      'validate-links',                    'validate-links-recheck',   '{"mode":"recheck","batch_limit":50}'),
      ('wf_validate_links_weekly',       'validate-links',                    'validate-links-weekly',    '{}')
    ) as t(slug, fn, workflow, payload)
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
    select edge_function, timeout_seconds into v_def
    from public.workflow_definitions where name = r.workflow and is_enabled;
    if v_def.edge_function is distinct from r.fn then
      raise notice '%: workflow % is disabled or no longer calls %; not adopted', r.slug, r.workflow, r.fn;
      continue;
    end if;
    select jobid, command into v_jobid, v_cmd
    from cron.job where jobname = coalesce(a.action->>'jobname', a.slug);
    v_cmd := coalesce(a.action->>'command', v_cmd, '');
    if v_cmd !~ ('enqueue_workflow\(\s*''' || r.workflow || '''')
       or (length(v_cmd) - length(replace(v_cmd, 'enqueue_workflow(', ''))) / length('enqueue_workflow(') <> 1
       or position('http_post' in lower(v_cmd)) > 0 then
      raise notice '%: command is not a single enqueue_workflow(''%''); not adopted', r.slug, r.workflow;
      continue;
    end if;

    v_new := 'select public.job_enqueue_automation(' || quote_literal(a.slug) || ')';
    update public.admin_automations
    set action = action || jsonb_build_object(
          'legacy_command', v_cmd,
          'command', v_new,
          'job', jsonb_build_object(
            'kind', 'invoke_function',
            'function', r.fn,
            'workflow', r.workflow,
            'body', r.payload::jsonb,
            'timeout_ms', least(coalesce(v_def.timeout_seconds, 300), 300) * 1000))
    where id = a.id;

    if v_jobid is not null then
      perform cron.alter_job(v_jobid, command => v_new);
    end if;
    v_adopted := v_adopted + 1;
  end loop;
  raise notice 'job runtime adopted % workflow start(s)', v_adopted;
end
$adopt$;

do $verify$
declare
  v_bad text;
  v_src text;
begin
  -- P1: job_enqueue_automation starts the workflow after the job insert, and
  -- the patch landed exactly once.
  v_src := regexp_replace(pg_get_functiondef('public.job_enqueue_automation(text)'::regprocedure),
                          '--[^' || chr(10) || ']*', '', 'g');
  if (length(v_src) - length(replace(v_src, 'public.job_workflow_start(', ''))) / length('public.job_workflow_start(') <> 1
     or position('public.job_workflow_start(' in v_src) < position('returning id into v_job_id' in v_src)
     or position('delete from public.runtime_jobs where id = v_job_id' in v_src) = 0 then
    raise exception 'P1 failed: job_enqueue_automation does not start workflows after the job is accepted';
  end if;

  -- P2: the close trigger is attached.
  if not exists (
    select 1 from pg_trigger
    where tgname = 'trg_runtime_jobs_close_workflow_run'
      and tgrelid = 'public.runtime_jobs'::regclass and not tgisinternal
  ) then
    raise exception 'P2 failed: trg_runtime_jobs_close_workflow_run is not attached';
  end if;

  -- P3: every adopted workflow start is an enqueue, keeps its rollback input,
  -- names its workflow, and points at that workflow's current function.
  select string_agg(a.slug, ', ') into v_bad
  from public.admin_automations a
  left join public.workflow_definitions d on d.name = a.action->'job'->>'workflow'
  left join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
  where a.action->'job' ? 'workflow'
    and (
      a.action->>'command' <> 'select public.job_enqueue_automation(' || quote_literal(a.slug) || ')'
      or position('enqueue_workflow(' in coalesce(a.action->>'legacy_command', '')) = 0
      or d.edge_function is distinct from a.action->'job'->>'function'
      or jsonb_typeof(a.action->'job'->'body') <> 'object'
      or (a.enabled and (j.jobid is null or j.command <> a.action->>'command'))
    );
  if v_bad is not null then
    raise exception 'P3 failed: workflow starts not in their adopted state: %', v_bad;
  end if;

  -- P4: nothing on the runtime posts through enqueue_workflow any more.
  select string_agg(a.slug, ', ') into v_bad
  from public.admin_automations a
  join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
  where a.action ? 'job' and j.command ilike '%enqueue_workflow%';
  if v_bad is not null then
    raise exception 'P4 failed: adopted rows still call enqueue_workflow: %', v_bad;
  end if;
end
$verify$;
