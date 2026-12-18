-- marketplace_staging_stall_resolution: a 60-row run took 89s of its 110s. 40 rows every 3
-- minutes (~60s a run, ~800 rows an hour); the advisory lock skips an overlap.
update public.admin_automations
   set action = jsonb_set(action, '{command}', to_jsonb('set statement_timeout=''110s''; select api_private.resolve_marketplace_staging_stalls(40,false);'::text)),
       schedule = '*/3 * * * *'
 where slug = 'marketplace_staging_stall_resolution';

select cron.schedule('marketplace_staging_stall_resolution', '*/3 * * * *',
  $c$set statement_timeout='110s'; select api_private.resolve_marketplace_staging_stalls(40,false);$c$);

do $verify$
begin
  if not exists (select 1 from cron.job j join public.admin_automations a on a.action->>'jobname' = j.jobname
                 where a.slug = 'marketplace_staging_stall_resolution' and a.enabled and j.active
                   and j.schedule = a.schedule and j.command like '%resolve_marketplace_staging_stalls(40,false)%') then
    raise exception 'recurring job missing or out of step with its registry row';
  end if;
end $verify$;
