-- event_venue_link: one statement instead of two.
--
-- The cron ran `SELECT public.run_event_venue_link(); SELECT public.reconcile_event_venue_link_reviews();`.
-- Two statements in one pg_cron command can stall the scheduler's startup (the
-- 2026-12-23 "job startup timeout" waves). Measured on prod: the two calls take ~51 s
-- together (~34 s once publisher_confirmed_event_address runs its checks last), well
-- inside the default 120 s statement timeout. A SELECT list is evaluated left to right,
-- so the link pass still runs before the review reconcile.

update public.admin_automations
   set action = jsonb_set(action, '{command}',
         to_jsonb('SELECT public.run_event_venue_link(), public.reconcile_event_venue_link_reviews();'::text)),
       updated_at = now()
 where slug = 'event_venue_link'
   and action ? 'command'
   and action->>'command' is distinct from 'SELECT public.run_event_venue_link(), public.reconcile_event_venue_link_reviews();';

do $cmd$
declare
  v_jobid bigint;
begin
  select jobid into v_jobid from cron.job where jobname = 'event_venue_link';
  if v_jobid is not null then
    perform cron.alter_job(v_jobid,
      command => 'SELECT public.run_event_venue_link(), public.reconcile_event_venue_link_reviews();');
  end if;
end
$cmd$;

do $verify$
begin
  if exists (select 1 from cron.job where jobname = 'event_venue_link'
             and command <> 'SELECT public.run_event_venue_link(), public.reconcile_event_venue_link_reviews();') then
    raise exception 'event_venue_link cron job was not updated';
  end if;
end
$verify$;
