-- Arm the verified refresh only when enabled; preserve explicit operator pauses.
select cron.schedule('review_worklist_refresh',schedule,
 public.admin_automation_effective_command(slug,action->>'command'))
from public.admin_automations where slug='review_worklist_refresh' and enabled
 and lifecycle_state='active' and last_run_status='success';

