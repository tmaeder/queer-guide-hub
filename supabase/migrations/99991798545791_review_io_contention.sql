set local lock_timeout = '500ms';
set local statement_timeout = '5s';

-- Avoid scanning pg_net response history when no legacy requests are outstanding.
-- Preserve the existing response parser, permissions and timeout cleanup paths.
do $patch$
declare
  body text;
begin
  body := pg_get_functiondef('public.run_i18n_translation_reap()'::regprocedure);
  if position('IF NOT EXISTS (SELECT 1 FROM public.i18n_translation_targets' in body) = 0 then
    if position('  -- Success. Reset the counter' in body) = 0 then
      raise exception 'Unexpected translation reaper definition';
    end if;
    execute replace(body, '  -- Success. Reset the counter', $guard$  IF NOT EXISTS (SELECT 1 FROM public.i18n_translation_targets WHERE last_request_id IS NOT NULL) THEN
    RETURN jsonb_build_object('ok',0,'client_error',0,'server_error',0,'partial',0,'still_open',0);
  END IF;

  -- Success. Reset the counter$guard$);
  end if;

  body := pg_get_functiondef('public.reap_stuck_workflow_runs()'::regprocedure);
  if position('v_reconciled := 0;' in body) = 0 then
    if position('  WITH matched AS (' in body) = 0 or position('INTO v_reconciled FROM matched;' in body) = 0 then
      raise exception 'Unexpected workflow reaper definition';
    end if;
    body := replace(body, '  WITH matched AS (', $guard$  v_reconciled := 0;
  IF EXISTS (SELECT 1 FROM public.workflow_runs
             WHERE status = 'running' AND queue_name = 'direct' AND invoke_request_id IS NOT NULL) THEN
  WITH matched AS ($guard$);
    execute replace(body, 'INTO v_reconciled FROM matched;', $guard$INTO v_reconciled FROM matched;
  END IF;$guard$);
  end if;
end
$patch$;

-- Separate reconciliation from autonomy (:01/5), and hourly resolution
-- from worklist refresh (:12/15). Keep cadence and operator overrides.
select public.cron_reschedule_logged(j.jobname, s.new_schedule, 'review_io_contention_v1')
from (values
  ('review_case_reconcile', '1-59/15 * * * *', '4-59/15 * * * *'),
  ('review_automatic_resolution', '27 * * * *', '28 * * * *')
) s(jobname, old_schedule, new_schedule)
join cron.job j on j.jobname = s.jobname and j.schedule = s.old_schedule
join public.admin_automations a on coalesce(a.action->>'jobname', a.slug) = j.jobname
  and a.schedule = s.old_schedule;

-- Match the two ordered SKIP LOCKED selectors in run_review_autonomy.
create index if not exists review_autonomy_logos_idx on public.review_queue (id)
where review_type = 'logo_quality' and status = 'pending' and resolved_by is null;

-- Keep both OR branches so the planner can prove the partial predicate
-- even when the eligible lists overlap.
create index if not exists review_autonomy_events_idx on public.event_quality_issues (id)
where status = 'open' and reviewed_by is null and resolution is null
  and (issue_code in ('CATEGORY_UNRESOLVED','IMAGE_PLACEHOLDER','IMAGE_REUSED',
    'IMAGE_CONTENT_REUSED','IMAGE_LOW_RES','DESCRIPTION_REUSED',
    'CURRENT_URL_MISSING','NAMED_VENUE_UNLINKED')
       or issue_code in ('CATEGORY_UNRESOLVED','IMAGE_REUSED','IMAGE_CONTENT_REUSED'));
