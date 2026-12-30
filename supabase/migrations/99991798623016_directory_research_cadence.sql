-- The job body suppresses invocations when no public, unheld case is due.
update public.admin_automations set schedule='*/2 * * * *'
 where slug='directory_review_research';

select cron.schedule(slug,schedule,action->>'command') from public.admin_automations
 where slug='directory_review_research' and enabled;
