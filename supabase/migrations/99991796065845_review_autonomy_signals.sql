-- Sentinel for the review autonomy passes (99991796064704 and follow-ups).
-- A machine that decides review cases can stop silently: cron unscheduled, the
-- registry row disabled, or a function erroring on every run. Any of those reads
-- exactly like "nothing left to decide". This reports the jobs, the 24h machine
-- writes and the active case count side by side so check-pipeline-health.mjs can
-- tell a drained queue from a dead machine.
create or replace function public.review_autonomy_signals() returns jsonb
language sql stable security definer set search_path='' as $fn$
 select jsonb_build_object(
  'probe_ok', true,
  'enabled', coalesce((select enabled from public.admin_automations where slug='review_autonomy'), false),
  'jobs', coalesce((select jsonb_object_agg(j.jobname, j.active) from cron.job j
    where j.jobname in ('review_autonomy','review_autonomy_venues','review_autonomy_event_description')), '{}'::jsonb),
  'failed_runs_24h', coalesce((select jsonb_object_agg(jobname, n) from (
    select j.jobname, count(*) n from cron.job_run_details d join cron.job j on j.jobid=d.jobid
    where j.jobname like 'review_autonomy%' and d.status='failed' and d.start_time > now()-interval '24 hours'
    group by 1) f), '{}'::jsonb),
  'machine_writes_24h', (select count(*) from public.admin_review_repairs
    where reason like 'autonomy\_%' and created_at > now()-interval '24 hours'),
  'machine_writes_by_arm_24h', coalesce((select jsonb_object_agg(reason, n) from (
    select reason, count(*) n from public.admin_review_repairs
    where reason like 'autonomy\_%' and created_at > now()-interval '24 hours' group by 1) a), '{}'::jsonb),
  'active_cases', (select count(*) from public.admin_review_cases where active))
$fn$;

revoke all on function public.review_autonomy_signals() from public, anon, authenticated;
grant execute on function public.review_autonomy_signals() to service_role;

do $verify$ begin
 if has_function_privilege('authenticated','public.review_autonomy_signals()','EXECUTE')
  or has_function_privilege('anon','public.review_autonomy_signals()','EXECUTE') then
  raise exception 'review_autonomy_signals is client-callable'; end if;
 if (public.review_autonomy_signals()->>'probe_ok')::boolean is not true then
  raise exception 'review_autonomy_signals probe failed'; end if;
end $verify$;
