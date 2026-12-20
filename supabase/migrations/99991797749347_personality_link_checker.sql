-- Personality link checker.
--
-- Nothing probed a personality's links: content_links held no personality
-- rows, and no edge function read personalities. Public personalities carry 56
-- own websites (measured 2026-12-19). personality-link-checker probes
-- website_url daily on the job runtime; a dead one (404/410 only) is hidden on
-- the page and dropped from the crawler JSON-LD sameAs.
--
-- profile_url and social_links are not probed: they point at social and
-- performer platforms that answer bots with 403/429, which link-health counts
-- as "blocked", never as dead, so a probe would add load and no signal.

alter table public.personalities
  add column if not exists website_status text,
  add column if not exists website_checked_at timestamptz;

comment on column public.personalities.website_status is
  'personality-link-checker verdict for website_url: live | dead_link (404/410) | blocked | unknown.';
comment on column public.personalities.website_checked_at is
  'When personality-link-checker last probed website_url (its work-list cursor).';

-- Checker bookkeeping is not a content change.
update public.content_versioned_tables
set ignore_columns = ignore_columns
  || array(select c from unnest(array['website_status', 'website_checked_at']) c
           where not (c = any (ignore_columns)))
where table_name = 'personalities';

insert into public.admin_automations
  (name, slug, action, enabled, trigger, schedule, conditions, managed_by, description, auto_pause_threshold)
values (
  'Personality website checker', 'personality_link_checker',
  jsonb_build_object(
    'type', 'cron',
    'command', 'select public.job_enqueue_automation(''personality_link_checker'')',
    'jobname', 'personality_link_checker',
    'job', jsonb_build_object(
      'kind', 'invoke_function',
      'function', 'personality-link-checker',
      'body', jsonb_build_object('batch_limit', 50),
      'timeout_ms', 120000)),
  true, '{"type":"schedule"}'::jsonb, '20 9 * * *', '[]'::jsonb, 'system',
  'Daily: probes public personalities'' own website_url. Only 404/410 mark it dead; the page then hides it.',
  3
)
on conflict (slug) do nothing;

do $cron$
begin
  if not exists (select 1 from cron.job where jobname = 'personality_link_checker') then
    perform cron.schedule('personality_link_checker', '20 9 * * *',
      $cmd$select public.job_enqueue_automation('personality_link_checker')$cmd$);
  end if;
end
$cron$;

do $verify$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'personalities'
                   and column_name = 'website_checked_at') then
    raise exception 'personality link checker: website_checked_at missing';
  end if;
  if not exists (select 1 from cron.job where jobname = 'personality_link_checker' and active) then
    raise exception 'personality link checker: no active cron job';
  end if;
end
$verify$;
