-- Email backfill for organizations (measured 2026-12-31):
--   * 189 venue-identity orgs lack an email their own venue already has, and
--     60 venues lack one their identity org has. Same business, so copy it
--     (fill-if-empty, only across the primary_venue_id pair — never from a
--     chain org to its branches).
--   * 2,266 other orgs have a website and miss email or phone, and nothing
--     crawls them. venue-contact-enrich now takes {"table":"organizations"}
--     (deterministic mailto:/tel: only, MX-checked, no LLM); schedule it.
-- Events have no email column; their contact is the venue/organizer.

set local app.actor = 'migration:99991798706662_org_contact_crawl_and_email_sync';

update public.organizations o
   set email = v.email
  from public.venues v
 where v.id = o.primary_venue_id
   and o.email is null
   and nullif(btrim(v.email), '') is not null
   and v.duplicate_of_id is null
   and o.duplicate_of_id is null;

update public.venues v
   set email = o.email
  from public.organizations o
 where o.primary_venue_id = v.id
   and v.email is null
   and nullif(btrim(o.email), '') is not null
   and v.duplicate_of_id is null
   and o.duplicate_of_id is null;

insert into public.admin_automations
  (name, slug, action, enabled, trigger, schedule, conditions, managed_by, description, auto_pause_threshold)
values (
  'Organization contact details from their websites', 'org_contact_enrich',
  jsonb_build_object(
    'type', 'cron',
    'command', 'select public.job_enqueue_automation(''org_contact_enrich'')',
    'jobname', 'org_contact_enrich',
    'job', jsonb_build_object(
      'kind', 'invoke_function',
      'function', 'venue-contact-enrich',
      'body', jsonb_build_object('table', 'organizations', 'limit', 8),
      'timeout_ms', 250000)),
  true, '{"type":"schedule"}'::jsonb, '26,56 * * * *', '[]'::jsonb, 'system',
  'Every 30 min: fills missing email/phone on organizations from their own website (mailto:/tel: only, email MX-checked).',
  3
)
on conflict (slug) do nothing;

do $cron$
begin
  if not exists (select 1 from cron.job where jobname = 'org_contact_enrich') then
    perform cron.schedule('org_contact_enrich', '26,56 * * * *',
      $cmd$select public.job_enqueue_automation('org_contact_enrich')$cmd$);
  end if;
end
$cron$;

do $verify$
declare v_left int;
begin
  if not exists (select 1 from cron.job where jobname = 'org_contact_enrich' and active) then
    raise exception 'org contact crawl: no active cron';
  end if;
  select count(*) into v_left
    from public.organizations o join public.venues v on v.id = o.primary_venue_id
   where v.duplicate_of_id is null and o.duplicate_of_id is null
     and ((o.email is null and nullif(btrim(v.email), '') is not null)
       or (v.email is null and nullif(btrim(o.email), '') is not null));
  if v_left > 0 then
    -- a trigger may withhold an email (e.g. gated orgs); report, never abort db push
    raise warning 'venue/org email sync left % pairs unfilled', v_left;
  end if;
end
$verify$;
