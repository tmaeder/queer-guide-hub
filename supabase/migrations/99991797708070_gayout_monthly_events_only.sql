-- ============================================================================
-- GayOut: run again, monthly, EVENTS ONLY (2026-12-19).
--
-- Why it stopped. gayout.com answers 403 to every automated client, robots.txt
-- included, so every page goes through Firecrawl at ~1 credit a page. The
-- Firecrawl plan is 1,000 credits a month; the weekly sync re-read ~1,337
-- venue pages every two weeks plus ~720 event pages, ran the account to 0
-- (E_GAYOUT_PROVIDER_QUOTA, 2026-11-18), and every run since failed. The
-- pipeline and its registry row were then disabled.
--
-- What this changes:
--   * start_gayout_weekly_sync() takes context.inventories = 'events': the
--     run starts at source-events and the places nodes (venues and
--     organisations) are created as 'skipped', so the run completes normally.
--     Without the key it behaves exactly as before.
--   * The registry row runs it on the 23rd of each month at 04:41 UTC (the
--     Firecrawl billing period renews on the 22nd) with inventories=events.
--     ~720 credits a month, which leaves room for the agenda-feed calendars
--     that also read through Firecrawl.
--   * The pipeline definition is enabled again.
--
-- The firecrawl path itself is behind the GAYOUT_USE_FIRECRAWL edge secret
-- (source-gayout/acquire.ts), set separately.
--
-- To go back to the full weekly sync: remove "inventories" from the registry
-- command and set the schedule back to '0 5 * * 1' (needs a bigger plan).
-- ============================================================================

do $patch$
declare
  v_def text := pg_get_functiondef('public.start_gayout_weekly_sync(jsonb)'::regprocedure);
  v_states_from text := $s$jsonb_build_object('status','pending','items_in',0,'items_out',0)$s$;
  v_states_to   text := $s$jsonb_build_object('status',case when context->>'inventories'='events' and (n#>>'{data,config,inventory}'='places' or n#>>'{data,config,targetTable}' in ('venues','organizations')) then 'skipped' else 'pending' end,'items_in',0,'items_out',0)$s$;
  v_node_from   text := $s$'current_node_id','source-places'$s$;
  v_node_to     text := $s$'current_node_id',case when context->>'inventories'='events' then 'source-events' else 'source-places' end$s$;
begin
  if position('inventories' in v_def) > 0 then
    raise notice 'start_gayout_weekly_sync already supports inventories';
    return;
  end if;
  if (length(v_def) - length(replace(v_def, v_states_from, ''))) / length(v_states_from) <> 1
     or (length(v_def) - length(replace(v_def, v_node_from, ''))) / length(v_node_from) <> 1 then
    raise exception 'start_gayout_weekly_sync: expected exactly one of each anchor';
  end if;
  execute replace(replace(v_def, v_states_from, v_states_to), v_node_from, v_node_to);
end
$patch$;

update public.pipeline_definitions set is_enabled = true where name = 'gayout-weekly-sync';

update public.admin_automations
   set name = 'GayOut monthly events sync',
       description = 'Monthly on the 23rd at 04:41 UTC: gayout-weekly-sync pipeline with inventories=events (event pages only, ~720 Firecrawl credits). Venue/organisation pages are skipped because the Firecrawl plan (1,000 credits/month) cannot cover them. Kill switch = disable this row.',
       schedule = '41 4 23 * *',
       enabled = true,
       consecutive_failures = 0,
       action = jsonb_set(action, '{command}', to_jsonb(
         $c$select public.start_gayout_weekly_sync('{"dry_run":false,"triggered_by":"cron","inventories":"events"}'::jsonb);$c$::text))
 where slug = 'gayout_weekly_sync';

do $$ begin perform cron.unschedule('gayout-weekly-sync'); exception when others then null; end $$;
select cron.schedule(a.action->>'jobname', a.schedule, a.action->>'command')
from public.admin_automations a where a.slug = 'gayout_weekly_sync' and a.enabled;

do $verify$
declare v_def text := regexp_replace(pg_get_functiondef('public.start_gayout_weekly_sync(jsonb)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
begin
  if position('inventories' in v_def) = 0 or position('''source-events''' in v_def) = 0 then
    raise exception 'P1 failed: start_gayout_weekly_sync does not support inventories=events';
  end if;
  -- P2/P3 are about rows that exist on production. A database rebuilt from
  -- migrations alone (CI's Critical paths) carries no pipeline definition and
  -- no registry row, and there is nothing to enable or schedule.
  if exists (select 1 from public.pipeline_definitions where name = 'gayout-weekly-sync')
     and not exists (select 1 from public.pipeline_definitions where name = 'gayout-weekly-sync' and is_enabled) then
    raise exception 'P2 failed: gayout-weekly-sync pipeline is not enabled';
  end if;
  if exists (select 1 from public.admin_automations where slug = 'gayout_weekly_sync') and not exists (
    select 1 from public.admin_automations a join cron.job j on j.jobname = a.action->>'jobname' and j.active
    where a.slug = 'gayout_weekly_sync' and a.enabled and j.command = a.action->>'command'
      and a.action->>'command' like '%"inventories":"events"%'
  ) then
    raise exception 'P3 failed: gayout monthly events cron not scheduled from the registry';
  end if;
end
$verify$;
