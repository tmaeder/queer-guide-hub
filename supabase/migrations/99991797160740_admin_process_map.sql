-- admin_process_map(): one live snapshot for the /admin/process-map React Flow
-- view — every registered automation plus the queue depths between the
-- pipeline stages.
--
-- SECURITY DEFINER because ingestion_staging is admin-only while the review
-- queues admit moderators; under INVOKER a moderator would see zeros that read
-- as "empty stage". Role-gated in the body, anon revoked.
--
-- Deliberately NOT included: a per-automation run count from
-- admin_automation_runs. That table holds ~685k rows and a 24h aggregate read
-- ~21k scattered rows in 10 s cold. last_run_at / last_run_status /
-- consecutive_failures on admin_automations carry the same live signal for
-- free. Every queue count below is an index-only scan on an existing partial
-- index (measured ~1 s cold in total, dominated by the enrichment backlog).

create or replace function public.admin_process_map()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
set statement_timeout to '6000ms'
as $fn$
declare
  v_automations jsonb;
  v_metrics jsonb;
begin
  if not public.has_any_role_jwt(array['admin'::app_role, 'moderator'::app_role]) then
    raise exception 'unauthorized' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'slug', a.slug,
           'name', a.name,
           'description', left(a.description, 400),
           'enabled', a.enabled,
           'schedule', a.schedule,
           'last_run_at', a.last_run_at,
           'last_run_status', a.last_run_status,
           'consecutive_failures', a.consecutive_failures,
           'lifecycle_state', a.lifecycle_state,
           'action_type', a.action->>'type',
           'trigger_type', a.trigger->>'type',
           'uses_job', a.action ? 'job',
           'target', coalesce(
             a.action->'job'->>'function',
             a.action->>'function',
             a.action->>'fn',
             substring(a.action->>'command' from 'functions/v1/([a-z0-9-]+)'),
             substring(a.action->>'command' from 'select public\.([a-z_]+)'),
             a.action->>'table')
         ) order by a.slug), '[]'::jsonb)
    into v_automations
    from public.admin_automations a;

  select jsonb_build_object(
    'staging_unnormalized', (select count(*) from public.ingestion_staging
                              where normalized_data is null),
    'staging_validate', (select count(*) from public.ingestion_staging
                          where ai_validation_status = 'pending' and disposition = 'pending'
                            and normalized_data is not null),
    'staging_dedup', (select count(*) from public.ingestion_staging
                       where ai_validation_status = 'approved' and dedup_status = 'pending'
                         and disposition = 'pending'),
    'staging_enrich', (select count(*) from public.ingestion_staging
                        where enrichment_status = 'pending' and disposition = 'pending'
                          and normalized_data is not null),
    'staging_review_human', (select count(*) from public.ingestion_staging
                              where review_status = 'pending_review' and disposition = 'pending'),
    'staging_commit_ready', (select count(*) from public.ingestion_staging
                              where ai_validation_status = 'approved' and disposition = 'pending'
                                and review_status = 'auto'),
    'runtime_queued', (select count(*) from public.runtime_jobs where status = 'queued'),
    'runtime_running', (select count(*) from public.runtime_jobs where status = 'running'),
    'reindex_queue', (select count(*) from public.search_reindex_queue),
    'reindex_last', (select to_jsonb(s) - 'singleton' from public.search_reindex_drain_stats s limit 1),
    'review_open', (select count(*) from public.entity_review_queue where status = 'open'),
    'dedup_open', (select count(*) from public.dedup_review_queue where status = 'open')
  ) into v_metrics;

  return jsonb_build_object(
    'generated_at', now(),
    'automations', v_automations,
    'metrics', v_metrics
  );
end
$fn$;

revoke all on function public.admin_process_map() from public, anon;
grant execute on function public.admin_process_map() to authenticated, service_role;

-- Postcondition: the definer must keep its role gate, and anon must not reach it.
do $verify$
declare
  v_src text;
begin
  select prosrc into v_src from pg_proc where oid = 'public.admin_process_map()'::regprocedure;
  if v_src not like '%has_any_role_jwt%' then
    raise exception 'admin_process_map is SECURITY DEFINER with no role gate in its body';
  end if;
  if has_function_privilege('anon', 'public.admin_process_map()', 'EXECUTE') then
    raise exception 'admin_process_map is executable by anon';
  end if;
end
$verify$;
