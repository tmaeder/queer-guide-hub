-- marketplace-enrich ran once a week over 60 pages and was killed with "CPU Time
-- exceeded" on 2026-12-16 and 12-23. It now reads a few pages per run and
-- resumes where it stopped (marketplace-enrich/enrich.ts), so it runs often.
set local lock_timeout = '5s';

update public.admin_automations set
  schedule = '13,43 * * * *',
  action = jsonb_set(action, '{job,body}', '{"batch_size": 10}'),
  description = 'Every 30 minutes: re-fetch up to 10 listings without a description or image, oldest check first.',
  consecutive_failures = 0
where slug = 'marketplace_enrich_weekly' and action ? 'job';
select cron.schedule('marketplace_enrich_weekly', a.schedule, a.action->>'command') from public.admin_automations a
where a.slug = 'marketplace_enrich_weekly' and a.enabled and a.action ? 'job';
