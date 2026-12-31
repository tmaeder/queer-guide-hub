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

-- Emails already in a venue's source payload that never reached the venue
-- (Overture `emails[]`, OSM `contact:email`, agendaq/yelp/outxout `email`):
-- 368 venues carry exactly one clean address. A free-mail address whose local
-- part names neither the venue nor a role (info@, contact@ ...) is a private
-- person's mailbox — publishing it next to a sauna or fetish bar can out
-- them — so those 30 are skipped. Gated venues are skipped: contact
-- enrichment is withheld there (withhold_gated_website_enrichment).
create temp table _payload_email on commit drop as
with raw as (
  select vs.venue_id, x.e
    from public.venue_sources vs
    join public.venues v on v.id = vs.venue_id
   cross join lateral (
     select m[1] e from regexp_matches(vs.payload::text,
       '"(?:email|contact:email|emails)"\s*:\s*\[?\s*"([^"]+)"', 'gi') m) x
   where v.email is null and v.duplicate_of_id is null and not v.safety_gated
     and vs.payload::text like '%@%'
), cleaned as (
  select venue_id, public.canonicalize_contact_email(
           lower(regexp_replace(split_part(btrim(e), ';', 1), 'mailto$|^mailto:', '', 'i'))) e
    from raw
), one as (
  select venue_id, min(e) e
    from cleaned
   where e ~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$'
   group by 1 having count(distinct e) = 1
)
select o.venue_id, o.e
  from one o join public.venues v on v.id = o.venue_id
 where not (split_part(o.e, '@', 2) ~ '^(gmail|googlemail|yahoo|ymail|hotmail|outlook|live|msn|aol|icloud|me|mac|gmx|web|free|orange|wanadoo|laposte|libero|t-online|yandex|mail|protonmail|proton|sfr|aliceadsl|neuf|bluewin)\.')
    or split_part(o.e, '@', 1) ~ '(info|contact|kontakt|hello|booking|reserv|office|club|bar|sauna|pride|event|team|admin|shop|cafe|hotel|disco|party|crew|asso)'
    or exists (select 1 from regexp_split_to_table(lower(v.name), '[^a-z0-9]+') t
                where length(t) >= 3 and position(t in split_part(o.e, '@', 1)) > 0);

update public.venues v set email = p.e
  from _payload_email p where p.venue_id = v.id and v.email is null;

insert into public.venue_field_provenance (venue_id, field, value, source, confidence, is_winning, observed_at)
select venue_id, 'email', jsonb_build_object('value', e, 'from', 'venue_sources.payload'), 'source_payload', 0.9, true, now()
  from _payload_email
on conflict (venue_id, field, source) do nothing;

-- Real websites sitting in source payloads, never committed (~400). Listing,
-- social and short-link hosts are not the venue's own site. Only where no
-- link check has condemned it. The contact crawler then reads them.
update public.venues v set website = s.url
  from (
    select distinct on (v2.id) v2.id, (regexp_match(vs.payload::text,
             '"(?:website|contact:website|websites|homepage)"\s*:\s*\[?\s*"(https?://[^"]+)"', 'i'))[1] url
      from public.venues v2 join public.venue_sources vs on vs.venue_id = v2.id
     where v2.website is null and v2.email is null and v2.duplicate_of_id is null and v2.closed_at is null
       and not v2.safety_gated and coalesce(v2.url_status, 'ok') = 'ok'
       and vs.payload::text ~* '"(website|contact:website|websites|homepage)"\s*:\s*\[?\s*"https?://'
     order by v2.id, vs.confidence desc nulls last
  ) s
 where s.id = v.id and v.website is null
   and s.url !~* '^https?://([a-z0-9-]+\.)*(facebook|instagram|tinyurl|display-magazin|agendaq|opentable|twitter|x|tiktok|linktr|google|yelp|tripadvisor|booking|spartacus|patroc|lavenderatlas|qmeet|outxout|milchjugend|bit|goo|wix|blogspot)\.';

-- Venue <-> identity-org email sync (after the payload fill, so it propagates).
update public.organizations o
   set email = v.email
  from public.venues v
 where v.id = o.primary_venue_id
   and o.email is null
   and nullif(btrim(v.email), '') is not null
   and v.duplicate_of_id is null
   and o.duplicate_of_id is null
   and not v.safety_gated and not coalesce(o.safety_gated, false);

update public.venues v
   set email = o.email
  from public.organizations o
 where o.primary_venue_id = v.id
   and v.email is null
   and nullif(btrim(o.email), '') is not null
   and v.duplicate_of_id is null
   and o.duplicate_of_id is null
   and not v.safety_gated and not coalesce(o.safety_gated, false);

-- The venue contact crawl was schedule-bound at 8 x 48 = 384 venues/day
-- against ~8,000 waiting. Every 10 minutes, cap 1,500/day.
update public.admin_automations
   set action = jsonb_set(action, '{job,body,daily_cap}', '1500'::jsonb)
 where slug = 'venue_contact_enrich';
select public.cron_reschedule_logged('venue_contact_enrich', '1,11,21,31,41,51 * * * *',
  'email backfill 2026-12-31: crawl every 10 min');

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
     and not v.safety_gated and not coalesce(o.safety_gated, false)
     and ((o.email is null and nullif(btrim(v.email), '') is not null)
       or (v.email is null and nullif(btrim(o.email), '') is not null));
  if v_left > 0 then
    -- a trigger may withhold an email (e.g. gated orgs); report, never abort db push
    raise warning 'venue/org email sync left % pairs unfilled', v_left;
  end if;
end
$verify$;
