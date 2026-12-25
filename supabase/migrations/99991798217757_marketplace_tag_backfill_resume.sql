-- Resume marketplace product tagging, and run it often enough to clear the backlog.
--
-- marketplace_tag_backfill auto-paused on 2026-12-23 after three 500s (12-21..23).
-- Every one was marketplace_due_for_tagging hitting PostgREST's 8s statement timeout
-- at 10:15 UTC (8,035 ms on 12-23) while the instance was saturated; the same call
-- measures 74 ms today. The nightly reconciler then unscheduled the cron, so nothing
-- has tagged a product since 12-20.
--
-- Throughput was the larger problem anyway: one run a day at batch 150 against
-- ~30,300 never-tagged active listings is ~200 days. Every 2 hours at 150 with a
-- daily cap of 1,800 clears it in ~17 days. A run is ~150 listing UPDATEs, which
-- only enqueue into search_reindex_queue.
--
-- The command is a pure-SQL job enqueue, so it is scheduled unwrapped (job runtime
-- rule: never wrap an enqueue in admin_automation_run_begin).

do $mig$
declare
  v_cmd text;
begin
  select action->>'command' into v_cmd
  from public.admin_automations where slug = 'marketplace_tag_backfill';

  if v_cmd is null then
    raise notice 'marketplace_tag_backfill not registered here; skipping';
    return;
  end if;

  update public.admin_automations
     set enabled = true,
         consecutive_failures = 0,
         schedule = '20 */2 * * *',
         action = jsonb_set(action, '{job,body,daily_cap}', '1800'::jsonb, true)
   where slug = 'marketplace_tag_backfill';

  perform cron.schedule('marketplace_tag_backfill', '20 */2 * * *', v_cmd);
end
$mig$;

do $verify$
declare
  v_ok int;
begin
  if not exists (select 1 from public.admin_automations where slug = 'marketplace_tag_backfill') then
    return;
  end if;
  select count(*) into v_ok
  from public.admin_automations a
  join cron.job j on j.jobname = a.slug and j.command = a.action->>'command'
  where a.slug = 'marketplace_tag_backfill'
    and a.enabled
    and j.active
    and j.schedule = '20 */2 * * *'
    and (a.action #>> '{job,body,daily_cap}')::int = 1800;
  if v_ok <> 1 then
    raise exception 'marketplace_tag_backfill not resumed (matched %)', v_ok;
  end if;
end
$verify$;
