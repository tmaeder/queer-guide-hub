-- review_autonomy: smaller batches, and the news pass in its own cron job.
--
-- 99991798035775 resumed review_autonomy at batch 150 with the news pass in the
-- same cron command, sized on a rolled-back run of 48 s + 13 s. Its first run
-- (2026-12-23 18:06 UTC) hit the 110 s timeout inside run_review_autonomy_news,
-- so nothing it did was kept: 2,756 logo cases still open. Re-measured at
-- 18:15 UTC (rolled back): run_review_autonomy(100) did not finish in 58 s,
-- run_review_autonomy(40) took 38 s, run_review_autonomy_news(500) took 22 s.
--
-- Now:
--   review_autonomy       run_review_autonomy(40) every 5 minutes
--   review_autonomy_news  run_review_autonomy_news(500) every 15 minutes
-- each with its own 110 s limit. Same throughput per hour for the main pass
-- (480 per block), about 3x headroom per run. The news function checks the
-- review_autonomy pause flag and takes its own advisory lock, so it stays
-- paused with the main job; it follows the other review_autonomy_* crons in
-- having no registry row of its own.
update public.admin_automations
   set schedule = '1-59/5 * * * *',
       consecutive_failures = 0,
       action = (action - 'also') || jsonb_build_object('args', jsonb_build_object('p_batch', 40, 'p_dry_run', false))
 where slug = 'review_autonomy';

select cron.schedule('review_autonomy', '1-59/5 * * * *',
  'set statement_timeout=''110s''; select api_private.run_review_autonomy(40,false);');

select cron.schedule('review_autonomy_news', '8-59/15 * * * *',
  'set statement_timeout=''110s''; select api_private.run_review_autonomy_news(500,false);');

do $verify$
begin
  if not exists (select 1 from cron.job where jobname = 'review_autonomy' and active
                 and command like '%run_review_autonomy(40,false)%'
                 and command not like '%run_review_autonomy_news%') then
    raise exception 'review_autonomy cron not rescheduled';
  end if;
  if not exists (select 1 from cron.job where jobname = 'review_autonomy_news' and active
                 and command like '%run_review_autonomy_news(500,false)%') then
    raise exception 'review_autonomy_news cron missing';
  end if;
end $verify$;
