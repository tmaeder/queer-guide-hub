-- Resume review_research, auto-paused on 2026-12-21 19:32.
--
-- It failed three runs in a row (19:22, 19:27, 19:32) with
-- "claim_admin_review_research_jobs: canceling statement due to statement
-- timeout": the claim is called through PostgREST (8 s limit) during the
-- instance saturation the 2026-12-18 cron load relief describes. Measured on
-- 2026-12-23 the claim selector takes 0.6-2.1 s over 138 research cases, so
-- the pause no longer reflects a defect. While paused, 146 queued venue
-- research cases have not moved, and the nightly reconciler removed the cron.
--
-- Re-enable the registry row (failure count reset) and recreate the cron with
-- the registry command, in the same shape as review_jev.
update public.admin_automations
   set enabled = true, consecutive_failures = 0
 where slug = 'review_research';

select cron.schedule('review_research', '2-59/5 * * * *',
  $c$select public.job_enqueue_automation('review_research')$c$);

do $verify$
begin
  -- Only prod has the registry row; a fresh database (Critical paths) has none to enable.
  if exists (select 1 from public.admin_automations where slug = 'review_research')
     and not exists (select 1 from public.admin_automations where slug = 'review_research' and enabled) then
    raise exception 'review_research is not enabled';
  end if;
  if not exists (select 1 from cron.job where jobname = 'review_research' and active
                 and command = $c$select public.job_enqueue_automation('review_research')$c$) then
    raise exception 'review_research cron is not scheduled';
  end if;
end $verify$;
