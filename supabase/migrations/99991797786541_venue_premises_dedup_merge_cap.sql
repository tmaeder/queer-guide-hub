-- Cap the daily venue premises dedup at 30 merges per run.
--
-- run_venue_premises_dedup does the whole run in one transaction. On prod one
-- merge_venues call measured 3.6-5 s under load (its triggers geocode-check the survivor and
-- reindex search), and the pair scan ~80 s. The first cleanup run with cap 600 hit
-- its 15-minute timeout and rolled back every merge. With the default cap (200) the
-- registered 300 s limit would roll back the same way whenever a backlog exists.
-- 30 merges (~110-150 s at 3.6-5 s each) plus the scan fits in 300 s; a larger backlog drains over
-- several daily runs and is reported as `capped`.
--
-- The 2026-12-20 backlog (414 pairs) was drained once by hand in committed chunks,
-- so the daily job only sees new pairs from here on.

update public.admin_automations
   set action = jsonb_set(action, '{command}',
         to_jsonb('set statement_timeout=''300s''; select public.run_venue_premises_dedup(false, 30);'::text)),
       updated_at = now()
 where slug = 'venue_premises_dedup';

select cron.schedule('venue_premises_dedup', '41 17 * * *',
  $job$set statement_timeout='300s'; select public.run_venue_premises_dedup(false, 30);$job$);

do $verify$
begin
  if not exists (select 1 from cron.job where jobname = 'venue_premises_dedup'
                  and command like '%run_venue_premises_dedup(false, 30)%') then
    raise exception 'venue_premises_dedup cron does not carry the 30-merge cap';
  end if;
  if not exists (select 1 from public.admin_automations where slug = 'venue_premises_dedup'
                  and action->>'command' like '%run_venue_premises_dedup(false, 30)%') then
    raise exception 'venue_premises_dedup registry command does not carry the 30-merge cap';
  end if;
end $verify$;
