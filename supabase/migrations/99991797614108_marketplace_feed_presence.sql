-- Marketplace freshness: record what each feed actually lists, retire what it
-- stopped listing, and re-check first-strike broken links promptly.
--
-- WHY. 2026-12-18 analysis read `marketplace_listings.last_seen_at` as "last seen
-- in the merchant's feed" and counted 32,028 active listings unseen for 90+ days
-- from feeds that synced that week. THAT READING WAS WRONG, and acting on it would
-- have retired live products: writeToStaging() in refresh mode (the recurring
-- marketplace sources) deliberately SKIPS a product whose normalized payload is
-- unchanged, so last_seen_at only moves when something CHANGED. A stable product
-- is indistinguishable from a delisted one. Nothing in the schema records presence.
--
-- 1. marketplace_feed_presence: one row per (source_name, source_entity_id), stamped
--    by marketplace_mark_present() for EVERY product a refresh-mode batch fetched,
--    changed or not. At most one write per product per ~day (the upsert skips rows
--    stamped in the last 20 h), so a full re-sync is cheap.
-- 2. run_marketplace_absent_sweep(): demotes active listings to status='inactive'
--    (archived_reason='absent_from_feed') only where the evidence is real:
--      - the source's presence record is at least 60 days old (first stamp), AND
--      - in the last 14 days the source stamped presence for at least half of its
--        active listings (so it demonstrably fetches its whole catalogue rather than
--        a rotating slice), AND
--      - this listing has NO presence stamp in 45 days.
--    A source with no presence history is never touched, so the sweep is INERT
--    until stamping has run long enough to be trusted. That is deliberate.
--    Capped at 500 listings per run (every listing write fans out through the
--    search reindex). Reversible: archived_reason names the cause.
-- 3. marketplace_claim_link_checks(): a listing whose first check came back
--    broken (link_broken_streak >= 1) is re-checked after 2 days, first in line.
--    The checker already deactivates on the SECOND consecutive dead result, but
--    the claim only offered a listing again after 30 days, so 1,434 active
--    listings sat on a single broken result (oldest since 2026-09-22).

create table if not exists public.marketplace_feed_presence (
  source_name      text not null,
  source_entity_id text not null,
  first_present_at timestamptz not null default now(),
  last_present_at  timestamptz not null default now(),
  primary key (source_name, source_entity_id)
);
alter table public.marketplace_feed_presence enable row level security;
revoke all on public.marketplace_feed_presence from anon, authenticated;
create index if not exists marketplace_feed_presence_source_last_idx
  on public.marketplace_feed_presence (source_name, last_present_at);

create or replace function public.marketplace_mark_present(p_source_name text, p_ids text[])
returns integer
language sql
security definer
set search_path to 'public', 'pg_temp'
as $$
  with ins as (
    insert into public.marketplace_feed_presence as p (source_name, source_entity_id)
    select distinct p_source_name, x from unnest(p_ids) x where x is not null and x <> ''
    on conflict (source_name, source_entity_id) do update
      set last_present_at = now()
      where p.last_present_at < now() - interval '20 hours'
    returning 1
  )
  select count(*)::int from ins
$$;
revoke all on function public.marketplace_mark_present(text, text[]) from public, anon, authenticated;
grant execute on function public.marketplace_mark_present(text, text[]) to service_role;

create or replace function public.run_marketplace_absent_sweep(
  p_limit integer default 500, p_dry_run boolean default false)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $fn$
declare
  v_eligible jsonb;
  v_ids uuid[];
begin
  with src as (
    select p.source_name,
           min(p.first_present_at) first_stamp,
           count(*) filter (where p.last_present_at > now() - interval '14 days') recent
      from public.marketplace_feed_presence p
     group by 1
  ), active as (
    select s.source_slug, count(distinct s.listing_id) n
      from public.marketplace_listing_sources s
      join public.marketplace_listings m on m.id = s.listing_id
     where m.status = 'active' and m.duplicate_of_id is null
     group by 1
  ), trusted as (
    select src.source_name, src.recent, active.n
      from src join active on active.source_slug = src.source_name
     where src.first_stamp < now() - interval '60 days'
       and src.recent * 2 >= active.n
  )
  select coalesce(jsonb_agg(jsonb_build_object('source', source_name, 'present_14d', recent, 'active', n)), '[]'::jsonb)
    into v_eligible from trusted;

  select array_agg(id) into v_ids from (
    select m.id
      from public.marketplace_listings m
      join public.marketplace_listing_sources s on s.listing_id = m.id
     where m.status = 'active' and m.duplicate_of_id is null
       and s.source_slug in (select e->>'source' from jsonb_array_elements(v_eligible) e)
       and not exists (
         select 1 from public.marketplace_feed_presence p
          where p.source_name = s.source_slug and p.source_entity_id = s.source_entity_id
            and p.last_present_at > now() - interval '45 days')
       -- a listing carried by ANY source that still lists it stays
       and not exists (
         select 1 from public.marketplace_listing_sources s2
           join public.marketplace_feed_presence p2
             on p2.source_name = s2.source_slug and p2.source_entity_id = s2.source_entity_id
          where s2.listing_id = m.id and p2.last_present_at > now() - interval '45 days')
     group by m.id
     limit greatest(1, least(p_limit, 2000))
  ) x;

  if not p_dry_run and v_ids is not null then
    update public.marketplace_listings
       set status = 'inactive', archived_reason = 'absent_from_feed', archived_at = now()
     where id = any(v_ids) and status = 'active';
  end if;

  return jsonb_build_object(
    'dry_run', p_dry_run,
    'trusted_sources', v_eligible,
    'demoted', coalesce(array_length(v_ids, 1), 0));
end
$fn$;
revoke all on function public.run_marketplace_absent_sweep(integer, boolean) from public, anon, authenticated;

insert into public.admin_automations (slug, name, description, managed_by, enabled, schedule, trigger, action)
values (
  'marketplace_absent_sweep',
  'Marketplace: retire listings absent from their feed',
  'Demotes active listings that a trusted feed has not listed for 45 days (marketplace_feed_presence). Inert until a source has 60 days of presence history and fetches at least half its catalogue each fortnight. See 99991797614108.',
  'system', true, '47 14 * * *', '{"type":"schedule"}'::jsonb,
  jsonb_build_object('type', 'cron', 'command',
    $c$SET statement_timeout='300s'; SELECT public.run_marketplace_absent_sweep(500, false);$c$))
on conflict (slug) do nothing;

do $cron$
begin
  if not exists (select 1 from cron.job where jobname = 'marketplace_absent_sweep') then
    perform cron.schedule('marketplace_absent_sweep', '47 14 * * *',
      (select public.admin_automation_effective_command(slug, action->>'command')
         from public.admin_automations where slug = 'marketplace_absent_sweep'));
  end if;
end
$cron$;

-- ---------------------------------------------------------------------------
-- 3. Broken-link second strike: re-check first-strike listings after 2 days.
-- ---------------------------------------------------------------------------
-- Two separately locked candidate sets instead of one OR'd predicate: measured on
-- prod, the OR form took 24 s against the original 4 s because it defeats the
-- link_checked_at ordering. The re-check set is small and has its own partial index.
create index if not exists marketplace_listings_broken_recheck_idx
  on public.marketplace_listings (link_checked_at)
  where status = 'active' and link_broken_streak >= 1;

create or replace function public.marketplace_claim_link_checks(
  p_limit integer default 75, p_stale_days integer default 30, p_claim_token uuid default gen_random_uuid())
returns table(id uuid, external_url text, affiliate_url text, link_health text, link_broken_streak smallint)
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
BEGIN
  DELETE FROM public.marketplace_link_check_claims WHERE claimed_at < now() - interval '20 minutes';
  RETURN QUERY
  WITH pre_recheck AS MATERIALIZED (
    -- a first-strike broken link gets its confirming re-check first (99991797614108)
    SELECT l.id, l.link_checked_at, true AS recheck,
      coalesce(nullif(l.merchant_domain,''), nullif(l.source_type,''), 'unknown') domain_key
    FROM public.marketplace_listings l
    WHERE l.status = 'active' AND l.link_broken_streak >= 1
      AND l.link_checked_at < now() - interval '2 days'
      AND NOT EXISTS (SELECT 1 FROM public.marketplace_link_check_claims c WHERE c.listing_id = l.id)
    ORDER BY l.link_checked_at ASC, l.id
    LIMIT greatest(1, least(p_limit, 200))
    FOR UPDATE OF l SKIP LOCKED
  ), pre_stale AS MATERIALIZED (
    SELECT l.id, l.link_checked_at, false AS recheck,
      coalesce(nullif(l.merchant_domain,''), nullif(l.source_type,''), 'unknown') domain_key
    FROM public.marketplace_listings l
    WHERE l.status = 'active'
      AND (l.link_checked_at IS NULL OR l.link_checked_at < now() - make_interval(days => greatest(1, p_stale_days)))
      AND (l.last_seen_at IS NULL OR l.last_seen_at < now() - make_interval(days => greatest(1, p_stale_days)))
      AND NOT EXISTS (SELECT 1 FROM public.marketplace_link_check_claims c WHERE c.listing_id = l.id)
    ORDER BY l.link_checked_at ASC NULLS FIRST, l.id
    LIMIT greatest(500, least(p_limit * 20, 4000))
    FOR UPDATE OF l SKIP LOCKED
  ), preeligible AS (
    SELECT * FROM pre_recheck
    UNION ALL
    SELECT * FROM pre_stale WHERE pre_stale.id NOT IN (SELECT pre_recheck.id FROM pre_recheck)
  ), eligible AS MATERIALIZED (
    SELECT p.id, p.link_checked_at, p.recheck, row_number() OVER (
      PARTITION BY p.domain_key ORDER BY p.recheck DESC, p.link_checked_at ASC NULLS FIRST, p.id) domain_rank
    FROM preeligible p
  ), candidates AS MATERIALIZED (
    SELECT e.id FROM eligible e WHERE e.domain_rank <= 10
    ORDER BY e.recheck DESC, e.link_checked_at ASC NULLS FIRST, e.id
    LIMIT greatest(1, least(p_limit, 200))
  ), claimed AS (
    INSERT INTO public.marketplace_link_check_claims(listing_id, claim_token)
    SELECT candidates.id, p_claim_token FROM candidates ON CONFLICT DO NOTHING
    RETURNING listing_id
  )
  SELECT l.id, l.external_url, l.affiliate_url, l.link_health, l.link_broken_streak
  FROM claimed c JOIN public.marketplace_listings l ON l.id = c.listing_id;
END;
$function$;

do $verify$
begin
  -- The sweep must be inert while no source has trusted presence history.
  if (public.run_marketplace_absent_sweep(500, true) ->> 'demoted')::int <> 0
     and not exists (select 1 from public.marketplace_feed_presence
                      where first_present_at < now() - interval '60 days') then
    raise exception 'P1 failed: absent sweep would demote listings with no trusted presence history';
  end if;
  if position('recheck' in regexp_replace(pg_get_functiondef(
       'public.marketplace_claim_link_checks(integer,integer,uuid)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'P2 failed: link-check claim does not prioritise first-strike re-checks';
  end if;
end
$verify$;
