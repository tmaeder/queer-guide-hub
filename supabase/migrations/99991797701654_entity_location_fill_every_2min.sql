-- entity_location_fill: every 2 minutes instead of 5, to clear the remaining
-- ~5,700-row backlog (events 132, venues 2,504, orgs 3,036 on 2026-12-19) in
-- ~4 hours instead of ~9.5.
--
-- A run is ~1 s per row plus a ~9 s selector, so 50 rows fit inside 2 minutes,
-- but nothing guarantees it. Two overlapping runs would select the same rows,
-- so the command takes a transaction-scoped advisory try-lock: a run that finds
-- the previous one still going does nothing and exits. In a select with no FROM,
-- WHERE is evaluated before the target list, so the function is not called at
-- all when the lock is taken.
--
-- Registry and cron change together: admin_automations.action.command is the
-- canonical command and the reconciler rewrites a drifted cron job to it.

do $$
begin
  perform cron.schedule('entity_location_fill', '*/2 * * * *',
    $c$SELECT public.run_entity_location_fill(50) WHERE pg_try_advisory_xact_lock(hashtext('entity_location_fill'))$c$);
end $$;

update public.admin_automations
   set schedule = '*/2 * * * *',
       action = jsonb_build_object(
         'type', 'cron',
         'command', $c$SELECT public.run_entity_location_fill(50) WHERE pg_try_advisory_xact_lock(hashtext('entity_location_fill'))$c$,
         'jobname', 'entity_location_fill'),
       updated_at = now()
 where slug = 'entity_location_fill';

do $verify$
begin
  if not exists (select 1 from cron.job where jobname = 'entity_location_fill'
                 and schedule = '*/2 * * * *' and command like '%pg_try_advisory_xact_lock%') then
    raise exception 'P1 failed: entity_location_fill cron not on */2 with the lock';
  end if;
  if not exists (select 1 from public.admin_automations where slug = 'entity_location_fill'
                 and action->>'command' like '%pg_try_advisory_xact_lock%') then
    raise exception 'P2 failed: registry command not updated';
  end if;
end $verify$;
