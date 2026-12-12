-- Retire username_claim_reminders.
--
-- run_username_claim_reminders emailed accounts without a @username at 14 and
-- 2 days before the 2026-08-11 auto-assign deadline. It returns without
-- sending anything once now() >= that date, so it has posted nothing since
-- 2026-08-11 while its cron kept firing daily at 09:30. Measured 2026-12-12:
-- no profile has a NULL username.
--
-- House rule for a cron retirement: disable the registry row first, then a
-- guarded unschedule; never DELETE the row (a deleted row makes a live job
-- "unregistered", which no sweep auto-kills). lifecycle_state 'completed'
-- because the campaign finished rather than being superseded.
-- run_username_claim_reminders() is kept: it is inert and harmless.

update public.admin_automations
set enabled = false,
    lifecycle_state = 'completed',
    description = coalesce(description, '')
      || ' [COMPLETED 2026-12-12: the 2026-08-11 deadline has passed, the function sends'
      || ' nothing after it, and no profile is left without a username.'
      || ' Kept disabled rather than deleted so sync_automations_to_cron cannot re-arm it.]',
    updated_at = now()
where slug = 'username_claim_reminders'
  and enabled;

select cron.unschedule('username_claim_reminders')
where exists (select 1 from cron.job where jobname = 'username_claim_reminders');

do $verify$
begin
  if exists (select 1 from public.admin_automations where slug = 'username_claim_reminders' and enabled) then
    raise exception 'username_claim_reminders is still enabled';
  end if;
  if exists (select 1 from cron.job where jobname = 'username_claim_reminders') then
    raise exception 'username_claim_reminders is still scheduled';
  end if;
end
$verify$;
