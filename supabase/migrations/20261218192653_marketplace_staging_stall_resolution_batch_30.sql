-- marketplace_staging_stall_resolution: at 40 rows, 3 of 42 runs took over 90s
-- and the slowest 103s of its 110s (new-listing commits cost ~1.1s each).
-- 30 rows every 3 minutes keeps a run near 75s.
update public.admin_automations
   set action = jsonb_set(action, '{command}', to_jsonb('set statement_timeout=''110s''; select api_private.resolve_marketplace_staging_stalls(30,false);'::text))
 where slug = 'marketplace_staging_stall_resolution';

select cron.schedule('marketplace_staging_stall_resolution', '*/3 * * * *',
  $c$set statement_timeout='110s'; select api_private.resolve_marketplace_staging_stalls(30,false);$c$);

do $verify$
begin
  if not exists (select 1 from cron.job j join public.admin_automations a on a.action->>'jobname' = j.jobname
                 where a.slug = 'marketplace_staging_stall_resolution' and a.enabled and j.active
                   and j.schedule = a.schedule and j.command like '%resolve_marketplace_staging_stalls(30,false)%') then
    raise exception 'recurring job missing or out of step with its registry row';
  end if;
end $verify$;
