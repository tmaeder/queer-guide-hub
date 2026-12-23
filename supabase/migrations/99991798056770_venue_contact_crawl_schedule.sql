-- venue-contact-enrich: schedule it.
--
-- The function fills missing email/phone from a venue's OWN website
-- (mailto:/tel: first, MX-checked; LLM fallback review-gated). It had no
-- admin_automations row and no cron, so it never ran: enrichment_status
-- carried `contact_crawl` on 0 venues while 13,251 live venues with a website
-- lacked email or phone (measured 2026-12-23).
--
-- No index here on purpose: CREATE INDEX on venues needs a SHARE lock, and the
-- table has continuous writers (measured: lock_timeout hit in a 5 s dry run),
-- so db push would queue behind them and block every venue write while it
-- waited. The function orders by updated_at instead (idx_venues_updated_at).

-- Every 30 min, 8 venues per run: the function fetches up to 4 pages per venue
-- sequentially at a 10 s timeout, so 8 bounds a worst case well under the edge
-- wall. daily_cap 300 drains the backlog in ~6 weeks.
insert into public.admin_automations
  (name, slug, action, enabled, trigger, schedule, conditions, managed_by, description, auto_pause_threshold)
values (
  'Venue contact details from venue websites', 'venue_contact_enrich',
  jsonb_build_object(
    'type', 'cron',
    'command', 'select public.job_enqueue_automation(''venue_contact_enrich'')',
    'jobname', 'venue_contact_enrich',
    'job', jsonb_build_object(
      'kind', 'invoke_function',
      'function', 'venue-contact-enrich',
      'body', jsonb_build_object('limit', 8, 'daily_cap', 300),
      'timeout_ms', 250000)),
  true, '{"type":"schedule"}'::jsonb, '11,41 * * * *', '[]'::jsonb, 'system',
  'Every 30 min: fills missing email/phone from the venue''s own website (deterministic auto-apply, LLM fallback reviewed in the Venue quality queue).',
  3
)
on conflict (slug) do nothing;

do $cron$
begin
  if not exists (select 1 from cron.job where jobname = 'venue_contact_enrich') then
    perform cron.schedule('venue_contact_enrich', '11,41 * * * *',
      $cmd$select public.job_enqueue_automation('venue_contact_enrich')$cmd$);
  end if;
end
$cron$;

do $verify$
begin
  if not exists (select 1 from cron.job where jobname = 'venue_contact_enrich' and active) then
    raise exception 'venue contact crawl: no active cron';
  end if;
end
$verify$;
