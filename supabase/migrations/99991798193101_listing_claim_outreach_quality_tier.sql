-- Claim outreach: a quality tier so the first emails go to strong listings.
-- Design: docs/plans/2026-12-25-claim-outreach-quality-tier-design.md
--
-- high = venue: quality_score >= 80, indexable, website not broken
--        organization: completeness_score >= 85 and trust 'auto' (email domain = root website)
-- Measured 2026-12-25: 361 venues + 444 organizations of 5,969 candidates.
-- completeness_score alone does not separate organizations (1,398 of 1,403 are >= 60).
-- The automatic sender (still off) only ever sends 'high'.

alter table public.listing_claim_outreach_pool_cache
  add column if not exists tier text not null default 'normal',
  add column if not exists quality smallint;
alter table public.listing_claim_outreach_pool_cache drop constraint if exists listing_claim_outreach_pool_cache_tier_check;
alter table public.listing_claim_outreach_pool_cache
  add constraint listing_claim_outreach_pool_cache_tier_check check (tier in ('high', 'normal'));

create or replace function public.refresh_listing_claim_outreach_pool()
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v_start timestamptz := clock_timestamp(); v_rows int;
begin
  if public.listing_claim_outreach_caller() is distinct from 'service' then
    raise exception 'Service role required' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('claim-outreach-pool', 0));
  delete from public.listing_claim_outreach_pool_cache;
  insert into public.listing_claim_outreach_pool_cache(entity_type, entity_id, name, slug, city, country_code,
      email, email_masked, trust, created_at)
  select p.entity_type, p.entity_id, p.name, p.slug, p.city, p.country_code, p.email,
    public.listing_claim_mask_email(p.email),
    case when public.listing_claim_domain_matches(p.email, p.website) and public.listing_claim_website_is_root(p.website)
      then 'auto' else 'review' end,
    p.created_at
  from public.listing_claim_outreach_pool(null, null) p;
  get diagnostics v_rows = row_count;
  update public.listing_claim_outreach_pool_cache c
    set quality = v.quality_score,
        tier = case when v.quality_score >= 80 and v.seo_indexable
          and v.url_status is distinct from 'broken' then 'high' else 'normal' end
    from public.venues v where c.entity_type = 'venues' and v.id = c.entity_id;
  update public.listing_claim_outreach_pool_cache c
    set quality = o.completeness_score,
        tier = case when o.completeness_score >= 85 and c.trust = 'auto' then 'high' else 'normal' end
    from public.organizations o where c.entity_type = 'organizations' and o.id = c.entity_id;
  update public.listing_claim_outreach_settings set pool_refreshed_at = now();
  return jsonb_build_object('rows', v_rows,
    'ms', round(extract(epoch from clock_timestamp() - v_start) * 1000));
end;
$function$;

-- New parameter and result columns: PostgREST resolves by argument name, so the old overload goes.
drop function if exists public.listing_claim_outreach_candidates(text, text, text, integer, integer, interval);
create function public.listing_claim_outreach_candidates(p_type text default null, p_trust text default null,
  p_country_code text default null, p_limit integer default 50, p_offset integer default 0,
  p_min_age interval default null, p_tier text default null)
 returns table(entity_type text, entity_id uuid, name text, slug text, city text, country_code text,
   email_masked text, trust text, tier text, quality smallint)
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
begin
  if public.listing_claim_outreach_caller() is null then raise exception 'Admin required' using errcode = '42501'; end if;
  if p_type is not null and p_type not in ('organizations','venues','hotels') then
    raise exception 'Unsupported listing type' using errcode = '22023'; end if;
  if p_trust is not null and p_trust not in ('auto','review') then
    raise exception 'Unsupported trust filter' using errcode = '22023'; end if;
  if p_tier is not null and p_tier not in ('high','normal') then
    raise exception 'Unsupported quality filter' using errcode = '22023'; end if;
  return query
  with pool as (
    select c.* from public.listing_claim_outreach_pool_cache c
    where (p_type is null or c.entity_type = p_type)
      and (p_min_age is null or c.created_at <= now() - p_min_age)
      and (nullif(btrim(p_country_code), '') is null or upper(c.country_code) = upper(btrim(p_country_code)))
      and not exists (select 1 from public.listing_claim_invitations i
        where i.entity_type = c.entity_type and i.entity_id = c.entity_id and i.origin = 'outreach')
      and not exists (select 1 from public.listing_claim_invitations i
        where i.email = c.email and (i.origin = 'outreach' or i.status = 'declined'))
      and not exists (select 1 from public.listing_owner_claims o
        where o.entity_type = c.entity_type and o.entity_id = c.entity_id and o.status = 'verified')
      and not exists (select 1 from public.email_suppressions x where x.email = c.email)
      and not exists (select 1 from public.email_erased_mailboxes e
        where e.mailbox_hash = encode(sha256(convert_to(c.email, 'UTF8')), 'hex'))
  ), one as (
    -- one row per address: the oldest listing
    select distinct on (pool.email) pool.* from pool order by pool.email, pool.created_at, pool.entity_id
  )
  select one.entity_type, one.entity_id, one.name, one.slug, one.city, one.country_code, one.email_masked,
    one.trust, one.tier, one.quality
  from one
  where (p_trust is null or one.trust = p_trust) and (p_tier is null or one.tier = p_tier)
  order by (one.tier = 'high') desc, one.quality desc nulls last, (one.trust = 'auto') desc,
    one.created_at, one.entity_id
  limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0);
end;
$function$;
revoke all on function public.listing_claim_outreach_candidates(text, text, text, integer, integer, interval, text) from public, anon;
grant execute on function public.listing_claim_outreach_candidates(text, text, text, integer, integer, interval, text)
  to authenticated, service_role;

create or replace function public.listing_claim_outreach_state()
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare s public.listing_claim_outreach_settings; v_sent int; v_window int; v_bounces int; v_complaints int; v_reason text;
begin
  if public.listing_claim_outreach_caller() is null then raise exception 'Admin required' using errcode = '42501'; end if;
  select * into s from public.listing_claim_outreach_settings;
  select count(*) into v_sent from public.listing_claim_invitations
    where origin = 'outreach' and sent_at > now() - interval '24 hours';
  select count(*), count(*) filter (where r.status = 'bounced') into v_window, v_bounces from (
    select o.status from public.listing_claim_invitations i
      join public.email_outbox o on o.idempotency_key = 'listing-claim-outreach:' || i.id::text
    where i.origin = 'outreach' and (s.resumed_at is null or i.sent_at > s.resumed_at)
    order by i.sent_at desc limit 100) r;
  select count(*) into v_complaints from public.listing_claim_invitations i
    join public.email_outbox o on o.idempotency_key = 'listing-claim-outreach:' || i.id::text
    where i.origin = 'outreach' and (s.resumed_at is null or o.updated_at > s.resumed_at) and o.status = 'complained';
  v_reason := case
    when v_complaints > 0 then 'A recipient marked an outreach email as spam.'
    when v_window >= 20 and v_bounces * 20 >= v_window then
      format('%s of the last %s outreach emails bounced.', v_bounces, v_window)
  end;
  return jsonb_build_object('sent_24h', v_sent, 'cap', s.daily_cap, 'remaining', greatest(s.daily_cap - v_sent, 0),
    'paused', v_reason is not null, 'pause_reason', v_reason, 'complaints', v_complaints,
    'bounces', v_bounces, 'window', v_window, 'resumed_at', s.resumed_at,
    'pool_refreshed_at', s.pool_refreshed_at,
    'pool_rows', (select count(*) from public.listing_claim_outreach_pool_cache),
    'high_rows', (select count(*) from public.listing_claim_outreach_pool_cache where tier = 'high'));
end;
$function$;

create or replace function public.run_listing_claim_outreach_auto(p_limit integer default 50)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v_state jsonb; v_n int; v_items jsonb;
begin
  if public.listing_claim_outreach_caller() is distinct from 'service' then
    raise exception 'Service role required' using errcode = '42501';
  end if;
  v_state := public.listing_claim_outreach_state();
  if (v_state->>'paused')::boolean then
    return jsonb_build_object('paused', true, 'pause_reason', v_state->>'pause_reason', 'sent', 0);
  end if;
  if v_state->>'pool_refreshed_at' is null or (v_state->>'pool_refreshed_at')::timestamptz < now() - interval '7 hours' then
    perform public.refresh_listing_claim_outreach_pool();
  end if;
  v_n := least(greatest(coalesce(p_limit, 50), 0), 50, (v_state->>'remaining')::int);
  if v_n = 0 then return jsonb_build_object('paused', false, 'sent', 0, 'remaining', v_state->'remaining'); end if;
  select coalesce(jsonb_agg(jsonb_build_object('type', c.entity_type, 'id', c.entity_id)), '[]'::jsonb) into v_items
    from public.listing_claim_outreach_candidates(p_trust => 'auto', p_tier => 'high', p_limit => v_n,
      p_min_age => interval '7 days') c;
  if jsonb_array_length(v_items) = 0 then return jsonb_build_object('paused', false, 'sent', 0, 'remaining', v_state->'remaining'); end if;
  return public.send_listing_claim_invitations(v_items, 'auto') || jsonb_build_object('paused', false);
end;
$function$;

-- Tier the cache already built, so the panel is right before the next 6-hourly rebuild.
update public.listing_claim_outreach_pool_cache c
  set quality = v.quality_score,
      tier = case when v.quality_score >= 80 and v.seo_indexable
        and v.url_status is distinct from 'broken' then 'high' else 'normal' end
  from public.venues v where c.entity_type = 'venues' and v.id = c.entity_id;
update public.listing_claim_outreach_pool_cache c
  set quality = o.completeness_score,
      tier = case when o.completeness_score >= 85 and c.trust = 'auto' then 'high' else 'normal' end
  from public.organizations o where c.entity_type = 'organizations' and o.id = c.entity_id;
