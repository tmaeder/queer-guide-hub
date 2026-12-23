-- Retire cms-scheduled-publish.
--
-- Every minute it ran cms_run_scheduled_publish() over cms_scheduled_publish:
-- 1,360 runs on 2026-12-22..23, 431 ms average, and the table has never had
-- a row. Nothing writes it (no reference in src/ or supabase/functions/), and
-- content_metadata, the table it would publish, has 0 rows. The job was
-- created outside the migration path.
--
-- Registry row first, then a guarded unschedule (pattern 20260813100000):
-- sync_automations_to_cron() recreates any enabled row's missing cron, and
-- unschedules a disabled one. The row is kept, disabled, so it cannot re-arm.
-- cms_run_scheduled_publish() stays as the manual path.
--
-- Rollback: enabled = true on the row, then
--   select cron.schedule('cms-scheduled-publish', '* * * * *',
--                        'SELECT public.cms_run_scheduled_publish();');

update public.admin_automations
   set enabled = false,
       description = coalesce(description, '')
         || ' [RETIRED 2026-12-23: cms_scheduled_publish has never had a row and nothing writes it.'
         || ' Kept disabled so sync_automations_to_cron cannot re-arm it.]',
       updated_at = now()
 where slug = 'cms_scheduled_publish'
   and enabled;

select cron.unschedule('cms-scheduled-publish')
 where exists (select 1 from cron.job where jobname = 'cms-scheduled-publish');

do $verify$
begin
  if exists (select 1 from cron.job where jobname = 'cms-scheduled-publish') then
    raise exception 'cms-scheduled-publish is still scheduled';
  end if;
  if exists (select 1 from public.admin_automations where slug = 'cms_scheduled_publish' and enabled) then
    raise exception 'cms_scheduled_publish registry row is still enabled';
  end if;
end
$verify$;
