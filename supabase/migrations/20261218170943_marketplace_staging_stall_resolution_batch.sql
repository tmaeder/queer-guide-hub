-- marketplace_staging_stall_resolution: commit costs ~1.1s per new listing, so 300 rows a run could never finish
-- inside 110s. 60 rows every 5 minutes; re-enabled after a manual pause.
update public.admin_automations
   set action = jsonb_set(action, '{command}', to_jsonb('set statement_timeout=''110s''; select api_private.resolve_marketplace_staging_stalls(60,false);'::text)),
       schedule = '*/5 * * * *', enabled = true
 where slug = 'marketplace_staging_stall_resolution';

select cron.schedule('marketplace_staging_stall_resolution', '*/5 * * * *',
  $c$set statement_timeout='110s'; select api_private.resolve_marketplace_staging_stalls(60,false);$c$);

do $verify$
begin
  if not exists (select 1 from cron.job j join public.admin_automations a on a.action->>'jobname' = j.jobname
                 where a.slug = 'marketplace_staging_stall_resolution' and a.enabled and j.active
                   and j.schedule = a.schedule and j.command like '%resolve_marketplace_staging_stalls(60,false)%') then
    raise exception 'recurring job missing or out of step with its registry row';
  end if;
end $verify$;
