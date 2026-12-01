-- Venue logos that identify someone else (automation quality, part C: logos).
-- 5,526 venue logos were kept without identity proof ('auto_kept_current'). Most are the logo of
-- the venue's own website domain, which is right whenever the website is right. Two shapes are not:
--  1. The website is a third-party platform (booking site, event agenda, link page, site builder).
--     logo.dev then returns the PLATFORM's mark: 77 venues showed agendaq.fr's logo, 13 doctolib's.
--  2. One logo on several venues with different websites and no shared name word: e.g. a home
--     improvement shop and a car garage carrying the same logo. A shared logo alone is fine
--     (Marriott, Hilton, AIDES: chains share one site), so both conditions are required.
-- Risk rule: a wrong logo misleads, so it is hidden (monogram shows) and the old value is logged in
-- admin_review_repairs. logo_fetched_at stays set, so the logo sweep does not re-fetch the same mark.
set local lock_timeout='5s';

insert into public.data_invariants(slug, entity, risk, description, baseline) values
 ('venue_logo_platform_site','venue','high','Venue logo taken from a third-party platform website', 0),
 ('venue_logo_shared_unrelated','venue','high','One logo on unrelated venues with different websites', 0)
on conflict (slug) do update set description = excluded.description, risk = excluded.risk;

create or replace function api_private.venue_site_host(p_website text) returns text
language sql immutable set search_path = '' as $fn$
  select lower(regexp_replace(regexp_replace(coalesce(p_website,''), '^https?://(www\.)?', '', 'i'), '[/?#:].*$', ''));
$fn$;

create or replace function api_private.run_logo_identity_checks(p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare out jsonb := '{}'; v_ex int; v_vi int; v_rep int; v_sample jsonb;
begin
  select count(*) into v_ex from public.venues where duplicate_of_id is null and logo_url is not null;

  -- 1. Platform website.
  drop table if exists _plat;
  create temp table _plat on commit drop as
    select v.id, v.logo_url, api_private.venue_site_host(v.website) host
    from public.venues v
    where v.duplicate_of_id is null and v.logo_url is not null
      and api_private.venue_site_host(v.website) ~ ('^(agendaq\.fr|doctolib\.fr|drive\.google\.com|sites\.google\.com'
        || '|(.+\.)?(facebook|instagram|linktr|tiktok|twitter|x|youtube|linkedin|yelp|tripadvisor|eventbrite|meetup|foursquare)\.(com|ee|fr|de|co\.uk)'
        || '|.+\.(hub\.biz|glossgenius\.com|vagaro\.com|squarespace\.com|jimdofree\.com|wixsite\.com|weebly\.com|wordpress\.com'
        || '|blogspot\.com|business\.site|square\.site|carrd\.co|godaddysites\.com|webnode\.(com|fr|de)))$')
      and not exists (select 1 from public.content_revisions h where h.source_table = 'venues' and h.source_id = v.id
                        and h.actor_kind = 'human' and h.changed_fields && array['logo_url'])
    limit 300;
  select count(*), coalesce(jsonb_agg(id) filter (where rn <= 10), '[]') into v_vi, v_sample
    from (select id, row_number() over () rn from _plat) s;
  v_rep := 0;
  if not p_dry_run then
    with upd as (update public.venues v set logo_url = null, logo_fetched_at = coalesce(v.logo_fetched_at, now()), updated_at = now()
                 from _plat p where v.id = p.id returning v.id, p.logo_url, p.host)
    insert into public.admin_review_repairs(entity_type, entity_id, reason, previous_value, next_value)
    select 'venue', id, 'invariant_venue_logo_platform', jsonb_build_object('logo_url', logo_url, 'site', host),
           jsonb_build_object('logo_url', null) from upd;
    get diagnostics v_rep = row_count;
  end if;
  insert into public.data_invariant_runs(slug, dry_run, examined, violations, repaired, sample)
    values ('venue_logo_platform_site', p_dry_run, v_ex, v_vi, v_rep, v_sample);
  out := out || jsonb_build_object('venue_logo_platform_site', jsonb_build_object('violations', v_vi, 'repaired', v_rep));

  -- 2. Shared logo, unrelated venues: >1 registrable domain AND no name word (4+ chars, not generic) in common.
  drop table if exists _shared;
  create temp table _shared on commit drop as
    with v as (
      select v.id, v.logo_url,
        (select string_agg(p, '.' order by o) from (select p, o from unnest(string_to_array(api_private.venue_site_host(v.website), '.'))
           with ordinality t(p, o) order by o desc limit 2) z) rd,
        array(select distinct w from regexp_split_to_table(lower(v.name), '[^[:alnum:]]+') w
              where length(w) >= 4 and w not in ('club','hotel','sauna','cafe','coffee','lounge','restaurant','beach','center',
                'centre','house','store','shop','santé','sante','sexuelle')) toks
      from public.venues v where v.duplicate_of_id is null and v.logo_url is not null),
    g as (select logo_url from v group by logo_url
          having count(distinct rd) > 1
             and not exists (select 1 from v v2, unnest(v2.toks) t where v2.logo_url = v.logo_url group by t having count(*) >= 2))
    select v.id, v.logo_url from v join g using (logo_url)
    where not exists (select 1 from public.content_revisions h where h.source_table = 'venues' and h.source_id = v.id
                        and h.actor_kind = 'human' and h.changed_fields && array['logo_url'])
    limit 300;
  select count(*), coalesce(jsonb_agg(id) filter (where rn <= 10), '[]') into v_vi, v_sample
    from (select id, row_number() over () rn from _shared) s;
  v_rep := 0;
  if not p_dry_run then
    with upd as (update public.venues v set logo_url = null, logo_fetched_at = coalesce(v.logo_fetched_at, now()), updated_at = now()
                 from _shared s where v.id = s.id returning v.id, s.logo_url)
    insert into public.admin_review_repairs(entity_type, entity_id, reason, previous_value, next_value)
    select 'venue', id, 'invariant_venue_logo_shared', jsonb_build_object('logo_url', logo_url),
           jsonb_build_object('logo_url', null) from upd;
    get diagnostics v_rep = row_count;
  end if;
  insert into public.data_invariant_runs(slug, dry_run, examined, violations, repaired, sample)
    values ('venue_logo_shared_unrelated', p_dry_run, v_ex, v_vi, v_rep, v_sample);
  out := out || jsonb_build_object('venue_logo_shared_unrelated', jsonb_build_object('violations', v_vi, 'repaired', v_rep));

  return jsonb_build_object('dry_run', p_dry_run, 'checks', out);
end $fn$;
revoke all on function api_private.run_logo_identity_checks(boolean) from public, anon, authenticated;
grant execute on function api_private.run_logo_identity_checks(boolean) to service_role;

-- Measured by the nightly accuracy sampler (part B): a person spot-checks a few hides each week.
insert into public.automation_accuracy_rules(reason, verifier) values
 ('invariant_venue_logo_platform', 'person'),
 ('invariant_venue_logo_shared', 'person')
on conflict (reason) do nothing;

-- Runs right after the other invariants.
select cron.schedule('logo_identity_checks', '45 3 * * *',
  'set statement_timeout = ''240s''; select api_private.run_logo_identity_checks(false);');
insert into public.admin_automations(slug, name, managed_by, enabled, trigger, action, schedule)
values ('logo_identity_checks', 'Nightly venue logo identity checks', 'system', true, '{"type":"schedule"}',
        '{"type":"rpc","fn":"run_logo_identity_checks","jobname":"logo_identity_checks"}', '45 3 * * *')
on conflict (slug) do nothing;

-- First pass now.
select api_private.run_logo_identity_checks(false);

do $verify$ begin
  if exists (select 1 from public.venues v where v.duplicate_of_id is null and v.logo_url is not null
             and api_private.venue_site_host(v.website) in ('agendaq.fr','doctolib.fr')
             and not exists (select 1 from public.content_revisions h where h.source_table = 'venues' and h.source_id = v.id
                               and h.actor_kind = 'human' and h.changed_fields && array['logo_url'])) then
    raise exception 'platform logos still shown'; end if;
  -- Chains must survive: a shared logo on one website is not a defect.
  if (select count(*) from public.venues where duplicate_of_id is null and logo_url is not null
        and api_private.venue_site_host(website) like '%marriott.com') < 50 then
    raise exception 'chain logos were removed'; end if;
  if has_function_privilege('authenticated', 'api_private.run_logo_identity_checks(boolean)', 'EXECUTE') then
    raise exception 'logo checks are client-callable'; end if;
end $verify$;
