-- Read-only production snapshot. Cohort size separates throughput trial phases.
WITH runs AS (
 SELECT r.*,extract(epoch FROM finished_at-started_at) seconds,
  jsonb_array_length(coalesce(summary->'cohort','[]'::jsonb)) cohort_size
 FROM public.admin_automation_runs r
 WHERE started_at>now()-interval '1 hour'
  AND automation_slug IN('city_ingestion_pilot','venue_ingestion_queue',
   'event_ingestion_queue','personality_ingestion_queue','news_ingestion_queue','marketplace_ingestion_queue')
), run_stats AS (
 SELECT automation_slug,status,cohort_size,count(*) runs,
  min(started_at) first_run,max(started_at) last_run,
  round(avg(seconds)::numeric,3) avg_seconds,
  round(percentile_cont(.95)within group(order by seconds)::numeric,3) p95_seconds,
  sum(cohort_size) cohort_rows,
  sum(coalesce((summary#>>'{stages,commit,items_succeeded}')::integer,0)) native_commits,
  count(*)filter(where summary->>'deferred'='true') deferred,
  count(*)filter(where summary->>'more'='true') checkpointed
 FROM runs GROUP BY automation_slug,status,cohort_size
), queue_stats AS (
 SELECT c.domain,a.enabled,c.validation_ids IS NULL expanded,c.batch_size,
  c.max_batches_per_hour,c.hour_start,c.claimed_in_hour,
  count(q.*) total,
  count(*)filter(where q.generation>q.processed_generation OR q.stage_cursor>0) outstanding,
  count(*)filter(where (q.generation>q.processed_generation OR q.stage_cursor>0)
   AND q.next_attempt_at<=now() AND coalesce(q.lease_expires_at,now())<=now()) due,
  count(*)filter(where q.last_error IS NOT NULL) errors,
  count(*)filter(where q.lease_expires_at>now()) leased_rows,
  min(q.enqueued_at)filter(where q.generation>q.processed_generation) oldest_input
 FROM api_private.ingestion_domain_controls c
 JOIN public.admin_automations a ON a.slug=c.parent_slug
 LEFT JOIN api_private.ingestion_domain_queue q ON q.domain=c.domain
 GROUP BY c.domain,a.enabled,c.validation_ids,c.batch_size,c.max_batches_per_hour,c.hour_start,c.claimed_in_hour
), concurrency AS (
 SELECT max(active) peak_finalized_workers FROM(
  SELECT sum(delta)over(order by t,delta) active FROM(
   SELECT started_at t,1 delta FROM runs WHERE finished_at IS NOT NULL
   UNION ALL SELECT finished_at,-1 FROM runs WHERE finished_at IS NOT NULL
  )e
 )a
)
SELECT jsonb_build_object(
 'observed_at',now(),
 'dispatcher',(SELECT jsonb_build_object('enabled',enabled,
  'max_wake_requests',coalesce(action->>'max_wake_requests','1'),
  'concurrency_trial_started_at',action->>'concurrency_trial_started_at',
  'claim_wait_started_at',action->>'claim_wait_started_at',
  'cohort_restored_at',action->>'cohort_restored_at',
  'claim_overlap_observed_at',action->>'claim_overlap_observed_at',
  'validation_outcome',action->>'claim_wait_validation_outcome',
  'news_batch_trial_started_at',action->>'news_batch_trial_started_at')
  FROM public.admin_automations WHERE slug='ingestion_queue_dispatch'),
 'runs',(SELECT jsonb_agg(to_jsonb(r) ORDER BY automation_slug,cohort_size,status) FROM run_stats r),
 'queues',(SELECT jsonb_agg(to_jsonb(q) ORDER BY domain) FROM queue_stats q),
 'peak_finalized_workers',(SELECT peak_finalized_workers FROM concurrency),
 'active_domain_leases',(SELECT count(DISTINCT lease_token) FROM api_private.ingestion_domain_queue WHERE lease_expires_at>now()),
 'committed_unacknowledged',(SELECT count(*) FROM api_private.ingestion_domain_queue q
  JOIN public.ingestion_staging s ON s.id=q.staging_id
  WHERE s.disposition='committed' AND q.generation>q.processed_generation),
 'orphan_crons',(SELECT count(*) FROM cron.job j WHERE j.active AND NOT EXISTS(
  SELECT 1 FROM public.admin_automations a WHERE coalesce(a.action->>'jobname',a.slug)=j.jobname)),
 'independent_queue_schedules',(SELECT count(*) FROM public.admin_automations WHERE action->>'type'='queue_stage' AND schedule IS NOT NULL),
 'city',(SELECT jsonb_build_object('pending',pending,'attempts',attempts,'last_error',last_error,'updated_at',updated_at) FROM api_private.city_ingestion_queue)
) health;
