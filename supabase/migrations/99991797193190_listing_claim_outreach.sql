-- Listing claims: admin outreach batches, and the same sender on a daily schedule (shipped disabled).
--
-- An admin picks listings (organizations, venues, hotels) and we email each listed address one
-- claim link (listing_claim_invitations, origin 'outreach'). The email is a data notice: what we
-- publish, a link to manage or correct it, and "This isn't mine". Rules:
-- * one outreach email per address and per listing, ever: an address that received outreach for
--   any listing, or declined any link, is never emailed by outreach again;
-- * never to safety-gated, owned or closed listings, private hosts (bnb/apartment hotels), or
--   suppressed or erased mailboxes;
-- * at most daily_cap (50) outreach sends per 24 hours, manual and automatic together;
-- * sending pauses itself on any complaint, or on >= 5% bounces over the last 100 outreach sends
--   (once 20 exist); an admin resumes it. After a resume, bounces count for emails sent after it,
--   complaints for outbox rows that changed after it (a late complaint on an older email pauses).
-- run_listing_claim_outreach_auto() sends only to trust 'auto' candidates (the address is on the
-- listing's own root website) listed for more than 7 days. Its registry row is
-- disabled; enabling it lets the nightly sync_automations_to_cron create the job.
-- Candidates are read from listing_claim_outreach_pool_cache, rebuilt every 6 hours (a rebuild takes ~50 s on prod) by
-- refresh_listing_claim_outreach_pool() (enabled; it sends nothing): computing the pool over every
-- listing takes seconds on prod, past PostgREST's statement timeout. The sender still re-checks
-- each listing live, so a stale cache row can be listed but never emailed.

create table public.listing_claim_outreach_settings (
  id boolean primary key default true check (id),
  daily_cap integer not null default 50 check (daily_cap between 0 and 500),
  resumed_at timestamptz,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  pool_refreshed_at timestamptz
);
insert into public.listing_claim_outreach_settings default values;

create table public.listing_claim_invitation_batches (
  id uuid primary key default gen_random_uuid(),
  created_by uuid references auth.users(id) on delete set null,
  origin text not null check (origin in ('admin','auto')),
  requested_count integer not null default 0,
  sent_count integer not null default 0,
  created_at timestamptz not null default now()
);
alter table public.listing_claim_invitations add constraint listing_claim_invitations_batch_fk
  foreign key (batch_id) references public.listing_claim_invitation_batches(id) on delete set null not valid;
create index listing_claim_invitations_batch on public.listing_claim_invitations(batch_id) where batch_id is not null;
create index listing_claim_invitations_outreach_sent on public.listing_claim_invitations(sent_at desc) where origin = 'outreach';

create table public.listing_claim_outreach_pool_cache (
  entity_type text not null,
  entity_id uuid not null,
  name text,
  slug text,
  city text,
  country_code text,
  email text not null,
  email_masked text not null,
  trust text not null check (trust in ('auto','review')),
  created_at timestamptz,
  primary key (entity_type, entity_id)
);
create index listing_claim_outreach_pool_cache_trust on public.listing_claim_outreach_pool_cache(trust, created_at);
create index listing_claim_outreach_pool_cache_email on public.listing_claim_outreach_pool_cache(email);

alter table public.listing_claim_outreach_pool_cache enable row level security;
alter table public.listing_claim_outreach_settings enable row level security;
alter table public.listing_claim_invitation_batches enable row level security;
revoke all on public.listing_claim_outreach_settings, public.listing_claim_invitation_batches,
  public.listing_claim_outreach_pool_cache from public, anon, authenticated;

-- 'admin' for a signed-in admin; 'service' for service_role claims, or for a direct database session
-- (pg_cron) with no JWT claims that is neither PostgREST's login role nor a client role; else null.
create function public.listing_claim_outreach_caller()
returns text language plpgsql stable set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_claims jsonb;
begin
  if v_uid is not null then
    return case when public.is_admin(v_uid) then 'admin' end;
  end if;
  v_claims := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  if v_claims->>'role' = 'service_role' then return 'service'; end if;
  if v_claims is null and session_user <> 'authenticator'
     and coalesce(current_setting('role', true), 'none') not in ('anon', 'authenticated') then
    return 'service';
  end if;
  return null;
end;
$$;

-- Outreach outbox rows are joined by key from the invitations (index lookups, not a LIKE scan).
create function public.listing_claim_outreach_state()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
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
    'pool_rows', (select count(*) from public.listing_claim_outreach_pool_cache));
end;
$$;

create function public.listing_claim_outreach_resume()
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if public.listing_claim_outreach_caller() is distinct from 'admin' then
    raise exception 'Admin required' using errcode = '42501';
  end if;
  update public.listing_claim_outreach_settings set resumed_at = now(), updated_at = now(), updated_by = auth.uid();
  return public.listing_claim_outreach_state();
end;
$$;

-- The one eligibility rule. p_id null = every eligible listing (candidates); p_id set = that listing
-- (the sender's re-check). Published by the listing_owner_snapshot gates and open, not safety-gated,
-- not a private host, a valid address, no verified owner, never invited by outreach, and an address
-- that never received outreach, never declined a link, and is not suppressed or erased.
-- Always planned with its values (force_custom_plan): a p_id call is a primary-key lookup, never
-- a cached generic plan that scans every listing.
create function public.listing_claim_outreach_pool(p_type text, p_id uuid)
returns table(entity_type text, entity_id uuid, name text, slug text, city text, country_code text,
  email text, website text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
begin
  return query
  with l as (
    select 'venues'::text as lt, v.id as lid, v.name as lname, v.slug as lslug, coalesce(ci.name, v.city) as lcity,
      co.code as lcc, lower(btrim(v.email)) as lemail, v.website as lweb, v.created_at as lcreated
    from public.venues v
    left join public.cities ci on ci.id = v.city_id
    left join public.countries co on co.id = v.country_id
    where (p_type is null or p_type = 'venues') and (p_id is null or v.id = p_id)
      and v.email is not null and v.duplicate_of_id is null and v.closed_at is null
      and v.review_status is distinct from 'archived' and not coalesce(v.safety_gated, false)
    union all
    select 'organizations', o.id, o.name, o.slug, ci.name, co.code, lower(btrim(o.email)), o.website, o.created_at
    from public.organizations o
    left join public.cities ci on ci.id = o.city_id
    left join public.countries co on co.id = o.country_id
    where (p_type is null or p_type = 'organizations') and (p_id is null or o.id = p_id)
      and o.email is not null and o.duplicate_of_id is null and o.status = 'active'
      and not coalesce(o.safety_gated, false)
      and not (o.roles = '{venue}'::text[] and o.primary_venue_id is not null)
    union all
    select 'hotels', h.id, h.name, h.slug, coalesce(ci.name, h.city), co.code, lower(btrim(h.email)), h.website, h.created_at
    from public.hotels h
    left join public.cities ci on ci.id = h.city_id
    left join public.countries co on co.id = h.country_id
    where (p_type is null or p_type = 'hotels') and (p_id is null or h.id = p_id)
      and h.email is not null and h.duplicate_of_id is null and h.archived_at is null
      and not coalesce(h.safety_gated, false)
      and h.hotel_type is distinct from 'bnb' and h.hotel_type is distinct from 'apartment'
      and not exists (select 1 from public.location_closure_statuses cs
        where cs.slug = h.closure_status and cs.counts_as_closed)
  )
  select l.lt, l.lid, l.lname, l.lslug, l.lcity, l.lcc, l.lemail, l.lweb, l.lcreated
  from l
  -- the address shape of listing_claim_mask_email, inlined: a per-row call to a function with a SET
  -- clause is not inlined and costs ~0.5 ms per listing
  where l.lemail ~ '^[^[:space:]@,;<>"]+@[^[:space:]@,;<>"]+\.[^[:space:]@,;<>"]+$'
    and not exists (select 1 from public.listing_owner_claims c
      where c.entity_type = l.lt and c.entity_id = l.lid and c.status = 'verified')
    and not exists (select 1 from public.listing_claim_invitations i
      where i.entity_type = l.lt and i.entity_id = l.lid and i.origin = 'outreach')
    and not exists (select 1 from public.listing_claim_invitations d
      where d.email = l.lemail and d.status = 'declined')
    and not exists (select 1 from public.email_suppressions x where x.email = l.lemail)
    and not exists (select 1 from public.email_erased_mailboxes e
      where e.mailbox_hash = encode(sha256(convert_to(l.lemail, 'UTF8')), 'hex'))
    and not exists (select 1 from public.listing_claim_invitations r
      where r.email = l.lemail and r.origin = 'outreach');
end;
$$;

-- The address to send to, or null when the listing is not eligible.
create function public.listing_claim_outreach_eligible(p_type text, p_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select p.email from public.listing_claim_outreach_pool(p_type, p_id) p where p_id is not null limit 1;
$$;

-- Rebuilds the candidate cache (service caller: the 6-hourly cron or the auto runner).
create function public.refresh_listing_claim_outreach_pool()
returns jsonb language plpgsql security definer set search_path = '' as $$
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
  update public.listing_claim_outreach_settings set pool_refreshed_at = now();
  return jsonb_build_object('rows', v_rows,
    'ms', round(extract(epoch from clock_timestamp() - v_start) * 1000));
end;
$$;

-- Reads the cache only. Rows whose listing or address changed since the refresh in a way that
-- makes them ineligible (outreach sent, declined, owned, suppressed, erased) are dropped here by
-- indexed anti-joins; anything else stale is caught by the sender's live re-check.
create function public.listing_claim_outreach_candidates(p_type text default null, p_trust text default null,
  p_country_code text default null, p_limit integer default 50, p_offset integer default 0, p_min_age interval default null)
returns table(entity_type text, entity_id uuid, name text, slug text, city text, country_code text,
  email_masked text, trust text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.listing_claim_outreach_caller() is null then raise exception 'Admin required' using errcode = '42501'; end if;
  if p_type is not null and p_type not in ('organizations','venues','hotels') then
    raise exception 'Unsupported listing type' using errcode = '22023'; end if;
  if p_trust is not null and p_trust not in ('auto','review') then
    raise exception 'Unsupported trust filter' using errcode = '22023'; end if;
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
  select one.entity_type, one.entity_id, one.name, one.slug, one.city, one.country_code, one.email_masked, one.trust
  from one
  where p_trust is null or one.trust = p_trust
  order by (one.trust = 'auto') desc, one.created_at, one.entity_id
  limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

create function public.listing_claim_outreach_html(p text)
returns text language sql immutable set search_path = '' as $$
  select replace(replace(replace(replace(replace(p, '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;'), '''', '&#39;');
$$;

-- Internal: the outreach email for one listing. A data notice, English only (v1).
create function public.listing_claim_outreach_email(p_type text, p_id uuid, p_link text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_listing jsonb; v_city text; v_plain text; v_url text; v_where text; v_where_html text;
begin
  if p_type not in ('organizations','venues','hotels') then
    raise exception 'Unsupported listing type' using errcode = '22023'; end if;
  v_listing := public.listing_owner_snapshot(p_type, p_id);
  execute format('select ci.name from public.%I t join public.cities ci on ci.id = t.city_id where t.id = $1', p_type)
    into v_city using p_id;
  if v_city is null and p_type <> 'organizations' then
    execute format('select t.city from public.%I t where t.id = $1', p_type) into v_city using p_id;
  end if;
  v_plain := btrim(regexp_replace(regexp_replace(v_listing->>'name', '[[:cntrl:]]+', ' ', 'g'),
    '[\u200B-\u200F\u202A-\u202E\u2066-\u2069]', '', 'g'));
  v_city := nullif(btrim(regexp_replace(v_city, '[[:cntrl:]]+', ' ', 'g')), '');
  v_url := 'https://queer.guide/' || p_type || '/' || (v_listing->>'slug');
  v_where := v_plain || coalesce(' in ' || v_city, '');
  v_where_html := '<strong>' || public.listing_claim_outreach_html(v_plain) || '</strong>'
    || coalesce(' in ' || public.listing_claim_outreach_html(v_city), '');
  return jsonb_build_object(
    'subject', left('Your listing on queer.guide: ' || v_plain, 120),
    'html', '<p>queer.guide lists ' || v_where_html || ' with this email address: <a href="'
      || public.listing_claim_outreach_html(v_url) || '">' || public.listing_claim_outreach_html(v_url) || '</a></p>'
      || '<p>If you run it, you can keep the listing correct: <a href="'
      || public.listing_claim_outreach_html(p_link) || '">Manage this listing</a></p>'
      || '<p>This is the only email we send about this listing unless someone asks to manage it. If it isn''t yours or the address is wrong, open the same link and choose “This isn''t mine”, and we''ll flag the listing for correction.</p>'
      || '<p>queer.guide never asks for your password.</p>',
    'text', 'queer.guide lists ' || v_where || ' with this email address: ' || v_url || E'\n\n'
      || 'If you run it, you can keep the listing correct. Manage this listing: ' || p_link || E'\n\n'
      || 'This is the only email we send about this listing unless someone asks to manage it. If it isn''t yours or the address is wrong, open the same link and choose “This isn''t mine”, and we''ll flag the listing for correction.'
      || E'\n\nqueer.guide never asks for your password.');
end;
$$;

create function public.listing_claim_outreach_preview(p_type text, p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if public.listing_claim_outreach_caller() is distinct from 'admin' then
    raise exception 'Admin required' using errcode = '42501';
  end if;
  return public.listing_claim_outreach_email(p_type, p_id, 'https://queer.guide/claim/…');
end;
$$;

-- p_items = [{"type": "...", "id": "..."}], at most 50. 'admin' origin needs an admin, 'auto' the
-- service role or a session with no JWT (pg_cron). Ineligible, malformed and over-cap items are
-- skipped; nothing is sent while paused.
create function public.send_listing_claim_invitations(p_items jsonb, p_origin text default 'admin')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_caller text := public.listing_claim_outreach_caller(); v_state jsonb; v_remaining int; v_batch uuid;
  v_item jsonb; v_type text; v_id uuid; v_email text; v_token text; v_inv uuid; v_mail jsonb;
  v_sent int := 0; v_skipped int := 0; v_trimmed int := 0;
begin
  if p_origin is null or p_origin not in ('admin','auto') then
    raise exception 'Unsupported origin' using errcode = '22023'; end if;
  if (p_origin = 'admin' and v_caller is distinct from 'admin') or (p_origin = 'auto' and v_caller is distinct from 'service') then
    raise exception 'Admin required' using errcode = '42501'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 50 then
    raise exception 'Send a list of at most 50 listings' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('claim-outreach-send', 0));
  v_state := public.listing_claim_outreach_state();
  if (v_state->>'paused')::boolean then
    raise exception 'Outreach is paused: %', v_state->>'pause_reason' using errcode = 'P0001';
  end if;
  v_remaining := (v_state->>'remaining')::int;
  insert into public.listing_claim_invitation_batches(created_by, origin, requested_count)
    values (case when v_caller = 'admin' then auth.uid() end, p_origin, jsonb_array_length(p_items))
    returning id into v_batch;

  for v_item in select value from jsonb_array_elements(p_items) loop
    if v_sent >= v_remaining then v_trimmed := v_trimmed + 1; continue; end if;
    v_type := v_item->>'type';
    v_id := case when v_item->>'id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then (v_item->>'id')::uuid end;
    if v_id is null or v_type is null or v_type not in ('organizations','venues','hotels') then
      v_skipped := v_skipped + 1; continue;
    end if;
    v_email := public.listing_claim_outreach_eligible(v_type, v_id);
    -- the listing leaves the candidate cache whether it is sent now or no longer eligible
    delete from public.listing_claim_outreach_pool_cache c where c.entity_type = v_type and c.entity_id = v_id;
    if v_email is null then v_skipped := v_skipped + 1; continue; end if;
    v_token := encode(extensions.gen_random_bytes(32), 'hex');
    v_mail := public.listing_claim_outreach_email(v_type, v_id, 'https://queer.guide/claim/' || v_token);
    begin
      insert into public.listing_claim_invitations(entity_type, entity_id, email, origin, token_hash, requested_by, batch_id, expires_at)
      values (v_type, v_id, v_email, 'outreach', encode(sha256(convert_to(v_token, 'UTF8')), 'hex'),
        case when v_caller = 'admin' then auth.uid() end, v_batch, now() + interval '30 days')
      returning id into v_inv;
    exception when unique_violation then
      -- the one-outreach-per-listing index is the last line of defence
      v_skipped := v_skipped + 1; continue;
    end;
    perform public.email_enqueue('listing-claim-outreach:' || v_inv::text, v_email,
      jsonb_build_object('category', 'transactional', 'from', 'The Queer Guide <noreply@queer.guide>', 'to', v_email,
        'subject', v_mail->>'subject', 'html', v_mail->>'html', 'text', v_mail->>'text', 'headers', '{}'::jsonb),
      'listing_claim_outreach', now() + interval '7 days', null);
    v_sent := v_sent + 1;
  end loop;

  update public.listing_claim_invitation_batches set sent_count = v_sent where id = v_batch;
  return jsonb_build_object('batch_id', v_batch, 'sent', v_sent, 'skipped', v_skipped + v_trimmed,
    'trimmed', v_trimmed, 'remaining', greatest(v_remaining - v_sent, 0));
end;
$$;

-- Restated from 99991797183152 (grants kept by create or replace). New: declining an outreach link
-- flags the listing's email as disputed (hotels have enrichment_status but no needs_attention).
create or replace function public.decline_listing_claim_invitation(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v public.listing_claim_invitations; v_disputed jsonb;
begin
  select * into v from public.listing_claim_invitations
    where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex') for update;
  if not found then return jsonb_build_object('status', 'invalid'); end if;
  if v.status = 'sent' then
    update public.listing_claim_invitations set status = 'declined', responded_at = now() where id = v.id;
    if v.origin = 'outreach' then
      v_disputed := jsonb_build_object('listing_email_disputed', jsonb_build_object('at', now(), 'invitation_id', v.id));
      if v.entity_type = 'venues' then
        update public.venues set needs_attention = true, enrichment_status = coalesce(enrichment_status, '{}'::jsonb) || v_disputed
          where id = v.entity_id;
      elsif v.entity_type = 'organizations' then
        update public.organizations set needs_attention = true, enrichment_status = coalesce(enrichment_status, '{}'::jsonb) || v_disputed
          where id = v.entity_id;
      elsif v.entity_type = 'hotels' then
        update public.hotels set enrichment_status = coalesce(enrichment_status, '{}'::jsonb) || v_disputed
          where id = v.entity_id;
      end if;
    end if;
    return jsonb_build_object('status', 'declined');
  end if;
  return jsonb_build_object('status', v.status);
end;
$$;

create function public.listing_claim_outreach_batches(p_limit integer default 20)
returns table(id uuid, created_at timestamptz, origin text, created_by uuid, requested_count integer, sent_count integer,
  claimed bigint, declined bigint, bounced bigint, complained bigint, pending bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.listing_claim_outreach_caller() is distinct from 'admin' then
    raise exception 'Admin required' using errcode = '42501';
  end if;
  return query
  select b.id, b.created_at, b.origin, b.created_by, b.requested_count, b.sent_count,
    count(*) filter (where i.status = 'claimed'),
    count(*) filter (where i.status = 'declined'),
    count(*) filter (where o.status = 'bounced'),
    count(*) filter (where o.status = 'complained'),
    count(*) filter (where i.status = 'sent' and o.status is distinct from 'bounced' and o.status is distinct from 'complained')
  from (select * from public.listing_claim_invitation_batches x
        order by x.created_at desc limit least(greatest(coalesce(p_limit, 20), 1), 100)) b
  left join public.listing_claim_invitations i on i.batch_id = b.id
  left join public.email_outbox o on o.idempotency_key = 'listing-claim-outreach:' || i.id::text
  group by b.id, b.created_at, b.origin, b.created_by, b.requested_count, b.sent_count
  order by b.created_at desc;
end;
$$;

-- Daily: the same sender, for trust 'auto' candidates listed for more than 7 days. Returns
-- {paused: true} instead of raising.
create function public.run_listing_claim_outreach_auto(p_limit integer default 50)
returns jsonb language plpgsql security definer set search_path = '' as $$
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
    from public.listing_claim_outreach_candidates(p_trust => 'auto', p_limit => v_n, p_min_age => interval '7 days') c;
  if jsonb_array_length(v_items) = 0 then return jsonb_build_object('paused', false, 'sent', 0, 'remaining', v_state->'remaining'); end if;
  return public.send_listing_claim_invitations(v_items, 'auto') || jsonb_build_object('paused', false);
end;
$$;

-- Registry of record, shipped disabled. No cron.schedule here: enabling the row lets the nightly
-- sync_automations_to_cron(true) create the job (branch d: enabled row with schedule and command).
insert into public.admin_automations
  (name, slug, action, enabled, trigger, schedule, conditions, managed_by, description, auto_pause_threshold)
values (
  'Listing claim outreach', 'listing_claim_outreach_auto',
  jsonb_build_object('type', 'cron', 'command', 'select public.run_listing_claim_outreach_auto(50)', 'jobname', 'listing_claim_outreach_auto'),
  false, '{"type":"schedule"}'::jsonb, '15 10 * * *', '[]'::jsonb, 'system',
  'Daily: emails each eligible venue, organization and hotel listed for more than 7 days, whose address is on its own website, one claim link at its listed address (data notice, one email per listing ever). Shares the 50-per-24h outreach cap with /admin/ownership and pauses itself on a complaint or 5% bounces.',
  3
)
on conflict (slug) do nothing;

-- The 6-hourly cache refresh sends no email, so it ships enabled and is scheduled here; the nightly
-- sync would otherwise create the job only at its next run. The cache is not filled here: the
-- first refresh runs at :07.
insert into public.admin_automations
  (name, slug, action, enabled, trigger, schedule, conditions, managed_by, description, auto_pause_threshold)
values (
  'Listing claim outreach pool', 'listing_claim_outreach_pool_refresh',
  jsonb_build_object('type', 'cron', 'command', 'select public.refresh_listing_claim_outreach_pool()', 'jobname', 'listing_claim_outreach_pool_refresh'),
  true, '{"type":"schedule"}'::jsonb, '7 */6 * * *', '[]'::jsonb, 'system',
  'Every 6 hours: rebuilds the cache of listings eligible for an outreach claim email, read by /admin/ownership. Sends nothing.',
  3
)
on conflict (slug) do nothing;
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if not exists (select 1 from cron.job where jobname = 'listing_claim_outreach_pool_refresh') then
      perform cron.schedule('listing_claim_outreach_pool_refresh', '7 */6 * * *', 'select public.refresh_listing_claim_outreach_pool()');
    end if;
  end if;
end $$;

-- GRANTS (keep last)
revoke all on function public.listing_claim_outreach_caller(), public.listing_claim_outreach_state(),
  public.listing_claim_outreach_resume(), public.listing_claim_outreach_pool(text, uuid),
  public.listing_claim_outreach_eligible(text, uuid), public.listing_claim_outreach_html(text),
  public.listing_claim_outreach_candidates(text, text, text, integer, integer, interval),
  public.listing_claim_outreach_email(text, uuid, text), public.listing_claim_outreach_preview(text, uuid),
  public.send_listing_claim_invitations(jsonb, text), public.listing_claim_outreach_batches(integer),
  public.run_listing_claim_outreach_auto(integer), public.refresh_listing_claim_outreach_pool()
  from public, anon, authenticated;
grant execute on function public.listing_claim_outreach_state(), public.listing_claim_outreach_resume(),
  public.listing_claim_outreach_candidates(text, text, text, integer, integer, interval),
  public.listing_claim_outreach_preview(text, uuid), public.send_listing_claim_invitations(jsonb, text),
  public.listing_claim_outreach_batches(integer) to authenticated;
