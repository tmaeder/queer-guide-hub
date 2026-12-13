-- Listing claims: prove control of the listing's published email.
--
-- A signed-in claimant asks us to email a one-time link to the address on a
-- venue, organization or hotel. Opening the link (as the same account) creates
-- the ownership claim. It is verified instantly when the address is trustworthy
-- (its domain is the listing's own website, by the same rules as the email-domain
-- claim, and the listing's email did not change in the last 30 days); otherwise
-- the claim is pending for admin review.
--
-- listing_claim_invitations also carries the admin outreach invitations added
-- later (origin = 'outreach'). Only token hashes are stored. The raw token is in
-- the email body (email_outbox.payload, service-role only); self-service links
-- expire after 24 hours and work once.
--
-- Known limits:
-- * The "changed in the last 30 days" checks (the website, in PR 1, and the listing's
--   email here) read content_revisions. Its system rows are pruned after 21 days, so for
--   machine edits the effective window is 21 days, and nothing is recorded while
--   content_versioned_tables.enabled is false. Both cases fail open (the claim can be
--   verified instantly). The pruning is deliberately not changed here.
-- * Listings that are safety-gated (high-risk countries) never get a link: we do not email
--   a business there on a stranger's request.
-- * Per-account (3/day), per-listing (3/day) and per-address (3/day) caps apply. A gap
--   remains: one account can use up a listing's 3 links a day.

create table public.listing_claim_invitations (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null check (entity_type in ('organizations','venues','hotels')),
  entity_id uuid not null,
  email text not null check (email = lower(btrim(email))),
  origin text not null check (origin in ('outreach','self_service')),
  token_hash text not null unique,
  status text not null default 'sent' check (status in ('sent','claimed','declined','bounced')),
  batch_id uuid,
  requested_by uuid references auth.users(id) on delete set null,
  claim_id uuid references public.listing_owner_claims(id) on delete set null,
  sent_at timestamptz not null default now(),
  expires_at timestamptz not null,
  responded_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index listing_claim_invitations_one_outreach
  on public.listing_claim_invitations(entity_type, entity_id) where origin = 'outreach';
create index listing_claim_invitations_requester on public.listing_claim_invitations(requested_by, created_at desc);
create index listing_claim_invitations_listing on public.listing_claim_invitations(entity_type, entity_id, created_at desc);
create index listing_claim_invitations_email on public.listing_claim_invitations(email, status);
alter table public.listing_claim_invitations enable row level security;
revoke all on public.listing_claim_invitations from anon, authenticated;
grant select on public.listing_claim_invitations to authenticated;
create policy listing_claim_invitations_admin_read on public.listing_claim_invitations
  for select to authenticated using (public.is_admin((select auth.uid())));

create function public.listing_claim_mask_email(p_email text)
returns text language sql immutable set search_path = '' as $$
  select case when lower(btrim(coalesce(p_email, ''))) ~ '^[^[:space:]@,;<>"]+@[^[:space:]@,;<>"]+\.[^[:space:]@,;<>"]+$'
    then left(lower(btrim(p_email)), 1) || '***@' || substring(lower(btrim(p_email)) from '@([^@]+)$') end;
$$;
grant execute on function public.listing_claim_mask_email(text) to anon, authenticated;

create function public.request_listing_claim_code(p_type text, p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid(); v_listing jsonb; v_email text; v_token text; v_id uuid; v_link text;
  v_name text; v_plain text; v_gated boolean;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if p_type not in ('organizations','venues','hotels') then
    raise exception 'Email links are not available for this listing type' using errcode = '22023';
  end if;
  if not exists (select 1 from auth.users where id = v_uid and email_confirmed_at is not null) then
    raise exception 'Verify your account email before requesting ownership' using errcode = '42501';
  end if;
  v_listing := public.listing_owner_snapshot(p_type, p_id);
  v_email := lower(btrim(coalesce(v_listing->'values'->>'email', '')));
  if public.listing_claim_mask_email(v_email) is null then
    raise exception 'This listing has no email address' using errcode = '22023';
  end if;
  execute format('select (to_jsonb(t)->>''safety_gated'')::boolean from public.%I t where id = $1', p_type) into v_gated using p_id;
  if coalesce(v_gated, false) then
    raise exception 'Email links are not available for this listing' using errcode = '22023';
  end if;
  -- Fixed lock order: user, address, listing.
  perform pg_advisory_xact_lock(hashtextextended('claim-code-user:' || v_uid::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('claim-code-email:' || v_email, 0));
  perform pg_advisory_xact_lock(hashtextextended(p_type || ':' || p_id::text, 0));
  if exists (select 1 from public.listing_owner_claims where entity_type = p_type and entity_id = p_id and status = 'verified') then
    raise exception 'Listing already has a verified owner';
  end if;
  if exists (select 1 from public.listing_owner_claims where entity_type = p_type and entity_id = p_id
      and user_id = v_uid and status in ('rejected','revoked')) then
    raise exception 'This claim was declined or revoked; contact support';
  end if;
  if (select count(*) from public.listing_claim_invitations where requested_by = v_uid and origin = 'self_service'
      and created_at > now() - interval '24 hours') >= 3 then
    raise exception 'Too many links today. Try again tomorrow.';
  end if;
  if (select count(*) from public.listing_claim_invitations where entity_type = p_type and entity_id = p_id
      and origin = 'self_service' and created_at > now() - interval '24 hours') >= 3 then
    raise exception 'Too many links for this listing today. Try again tomorrow.';
  end if;
  if (select count(*) from public.listing_claim_invitations where email = v_email and origin = 'self_service'
      and created_at > now() - interval '24 hours') >= 3 then
    raise exception 'Too many links to this address today. Try again tomorrow.';
  end if;
  if exists (select 1 from public.listing_claim_invitations where email = v_email and status = 'declined'
      and responded_at > now() - interval '90 days') then
    raise exception 'This address asked us not to send these links';
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.listing_claim_invitations(entity_type, entity_id, email, origin, token_hash, requested_by, expires_at)
  values (p_type, p_id, v_email, 'self_service', encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), v_uid, now() + interval '24 hours')
  returning id into v_id;

  v_link := 'https://queer.guide/claim/' || v_token;
  v_plain := regexp_replace(v_listing->>'name', '[[:cntrl:]]', ' ', 'g');
  v_name := replace(replace(replace(replace(v_plain, '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;');
  perform public.email_enqueue(
    'listing-claim-code:' || v_id::text,
    v_email,
    jsonb_build_object('category', 'transactional', 'from', 'The Queer Guide <noreply@queer.guide>', 'to', v_email,
      'subject', 'Confirm you manage ' || v_plain || ' on queer.guide',
      'html', '<p>A queer.guide member asked to manage the listing <strong>' || v_name || '</strong>, which shows this email address.</p>'
        || '<p>If that was you, open this link within 24 hours, signed in with the same account:</p>'
        || '<p><a href="' || v_link || '">' || v_link || '</a></p>'
        || '<p>If it was not you, open the link and choose “This wasn''t me”, or ignore this email. queer.guide never asks for your password.</p>',
      'text', 'A queer.guide member asked to manage the listing ' || v_plain || ', which shows this email address. '
        || 'If that was you, open this link within 24 hours, signed in with the same account: ' || v_link
        || ' If it was not you, open the link and choose "This wasn''t me", or ignore this email. queer.guide never asks for your password.',
      'headers', '{}'::jsonb),
    'listing_claim_code',
    now() + interval '24 hours',
    null);
  return jsonb_build_object('masked_email', public.listing_claim_mask_email(v_email), 'expires_at', now() + interval '24 hours');
end;
$$;
revoke all on function public.request_listing_claim_code(text, uuid) from public, anon;
grant execute on function public.request_listing_claim_code(text, uuid) to authenticated;

-- NULL means the listed email is trustworthy (instant); otherwise the reasons, same rules as the
-- email-domain claim plus a recent change to the listing's email.
create function public.listing_claim_listed_email_review_reason(p_type text, p_id uuid, p_email text)
returns text language plpgsql stable security definer set search_path = '' as $$
declare v_website text; v_reasons text[] := '{}'; v_base text;
begin
  v_website := public.listing_owner_snapshot(p_type, p_id)->'values'->>'website';
  if not public.listing_claim_domain_matches(p_email, v_website) then
    v_reasons := array_append(v_reasons, 'listed email is not on the listing''s website domain');
  else
    v_base := public.listing_claim_domain_review_reason(p_type, p_id, p_email);
    if v_base is not null then v_reasons := array_append(v_reasons, v_base); end if;
  end if;
  if exists (select 1 from public.content_revisions r where r.source_table = p_type and r.source_id = p_id
      and 'email' = any(r.changed_fields) and r.created_at > now() - interval '30 days') then
    v_reasons := array_append(v_reasons, 'listing email changed recently');
  end if;
  return nullif(array_to_string(v_reasons, '; '), '');
end;
$$;
revoke all on function public.listing_claim_listed_email_review_reason(text, uuid, text) from public, anon, authenticated;

create function public.get_listing_claim_invitation(p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v public.listing_claim_invitations; v_listing jsonb;
begin
  select * into v from public.listing_claim_invitations
    where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex');
  if not found then return jsonb_build_object('status', 'invalid'); end if;
  begin
    v_listing := public.listing_owner_snapshot(v.entity_type, v.entity_id);
  exception when no_data_found then
    return jsonb_build_object('status', 'invalid');
  end;
  return jsonb_build_object(
    'status', case when v.status = 'sent' and v.expires_at <= now() then 'expired' else v.status end,
    'origin', v.origin,
    'entity_type', v.entity_type,
    'listing_name', v_listing->>'name',
    'listing_slug', v_listing->>'slug',
    'masked_email', public.listing_claim_mask_email(v.email),
    'requires_requester', v.origin = 'self_service');
end;
$$;

create function public.accept_listing_claim_invitation(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid(); v_email text; v public.listing_claim_invitations; v_listing jsonb;
  v_reason text; v_status text; v_host text; v_id uuid; v_old public.listing_owner_claims; v_note text;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  select email into v_email from auth.users where id = v_uid and email_confirmed_at is not null;
  if v_email is null then raise exception 'Verify your account email before requesting ownership' using errcode = '42501'; end if;
  select * into v from public.listing_claim_invitations
    where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex') for update;
  if not found or v.status <> 'sent' or v.expires_at <= now() then
    raise exception 'This link is no longer valid' using errcode = 'P0002';
  end if;
  if v.origin = 'self_service' and v.requested_by is distinct from v_uid then
    raise exception 'Open this link with the account that requested it' using errcode = '42501';
  end if;
  v_listing := public.listing_owner_snapshot(v.entity_type, v.entity_id);
  if lower(btrim(coalesce(v_listing->'values'->>'email', ''))) <> v.email then
    raise exception 'The listing''s email changed; request a new link' using errcode = 'P0002';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v.entity_type || ':' || v.entity_id::text, 0));
  select * into v_old from public.listing_owner_claims
    where entity_type = v.entity_type and entity_id = v.entity_id and user_id = v_uid;
  if found and v_old.status = 'verified' then
    -- Already the owner: nothing to create.
    update public.listing_claim_invitations set status = 'claimed', claim_id = v_old.id, responded_at = now() where id = v.id;
    return jsonb_build_object('claim_id', v_old.id, 'status', 'verified');
  end if;
  v_reason := public.listing_claim_listed_email_review_reason(v.entity_type, v.entity_id, v.email);
  if exists (select 1 from public.listing_owner_claims where entity_type = v.entity_type and entity_id = v.entity_id and status = 'verified') then
    v_reason := concat_ws('; ', v_reason, 'listing already has a verified owner');
  end if;
  v_status := case when v_reason is null then 'verified' else 'pending' end;
  if v_status = 'pending' and (not found or v_old.status = 'withdrawn')
     and (select count(*) from public.listing_owner_claims where user_id = v_uid and status = 'pending') >= 20 then
    raise exception 'Finish your pending claims before submitting more';
  end if;
  v_host := coalesce(public.listing_claim_website_host(v_listing->'values'->>'website'), 'queer.guide');
  v_note := format('Confirmed control of the listed email %s through a queer.guide link.', v.email)
    || coalesce(' Needs review: ' || v_reason || '.', '');

  insert into public.listing_owner_claims(entity_type, entity_id, user_id, contact_email, listing_name,
      evidence_url, evidence_notes, status, review_notes, reviewed_at)
  values (v.entity_type, v.entity_id, v_uid, v_email, v_listing->>'name', 'https://' || v_host, v_note,
      v_status,
      case when v_status = 'verified' then 'Verified automatically: confirmed the listed email, which uses the listing website''s domain.' end,
      case when v_status = 'verified' then now() end)
  on conflict (entity_type, entity_id, user_id) do update
    set status = excluded.status,
        -- a pending manual claim keeps its own evidence; the link confirmation is added to it
        evidence_url = case when listing_owner_claims.status = 'pending' then listing_owner_claims.evidence_url else excluded.evidence_url end,
        evidence_notes = case when listing_owner_claims.status = 'pending'
          then left(listing_owner_claims.evidence_notes || E'\n' || excluded.evidence_notes, 4000) else excluded.evidence_notes end,
        contact_email = excluded.contact_email, review_notes = excluded.review_notes,
        reviewed_by = null, reviewed_at = excluded.reviewed_at, updated_at = now()
    where listing_owner_claims.status in ('pending', 'withdrawn')
  returning id into v_id;
  if v_id is null then raise exception 'This claim was declined or revoked; contact support'; end if;

  update public.listing_claim_invitations set status = 'claimed', claim_id = v_id, responded_at = now() where id = v.id;
  insert into public.listing_owner_audit(claim_id, actor_id, action, changes)
    values (v_id, v_uid, case when v_status = 'verified' then 'verified_by_listed_email' else 'requested_by_listed_email' end,
      jsonb_build_object('invitation_id', v.id, 'listed_email', v.email, 'review_reason', v_reason,
        'previous_status', v_old.status, 'previous_evidence_url', v_old.evidence_url, 'previous_evidence_notes', v_old.evidence_notes));
  return jsonb_build_object('claim_id', v_id, 'status', v_status);
end;
$$;

create function public.decline_listing_claim_invitation(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v public.listing_claim_invitations;
begin
  select * into v from public.listing_claim_invitations
    where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex') for update;
  if not found then return jsonb_build_object('status', 'invalid'); end if;
  if v.status = 'sent' then
    update public.listing_claim_invitations set status = 'declined', responded_at = now() where id = v.id;
    return jsonb_build_object('status', 'declined');
  end if;
  return jsonb_build_object('status', v.status);
end;
$$;

revoke all on function public.get_listing_claim_invitation(text), public.accept_listing_claim_invitation(text),
  public.decline_listing_claim_invitation(text) from public;
grant execute on function public.get_listing_claim_invitation(text), public.decline_listing_claim_invitation(text) to anon, authenticated;
grant execute on function public.accept_listing_claim_invitation(text) to authenticated;

create or replace function public.listing_ownership_options(p_type text, p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_email text; v_match boolean; v_listing jsonb; v_listed text; v_masked text; v_gated boolean; v_code boolean;
begin
  if p_type not in ('organizations','venues','hotels') then
    return jsonb_build_object('domain_match', false, 'domain_instant', false, 'listed_email_masked', null, 'code_available', false);
  end if;
  v_listing := public.listing_owner_snapshot(p_type, p_id);
  execute format('select (to_jsonb(t)->>''safety_gated'')::boolean from public.%I t where id = $1', p_type) into v_gated using p_id;
  v_listed := lower(btrim(coalesce(v_listing->'values'->>'email', '')));
  -- A gated listing neither offers a link nor reveals its address.
  v_masked := case when coalesce(v_gated, false) then null else public.listing_claim_mask_email(v_listed) end;
  select email into v_email from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if v_email is null then
    return jsonb_build_object('domain_match', false, 'domain_instant', false, 'listed_email_masked', v_masked, 'code_available', false);
  end if;
  v_match := public.listing_claim_domain_matches(v_email, v_listing->'values'->>'website');
  v_code := v_masked is not null
    and not exists (select 1 from public.listing_owner_claims where entity_type = p_type and entity_id = p_id and status = 'verified')
    and not exists (select 1 from public.listing_claim_invitations where email = v_listed and status = 'declined'
      and responded_at > now() - interval '90 days');
  return jsonb_build_object(
    'domain_match', v_match,
    'domain_instant', v_match and public.listing_claim_domain_review_reason(p_type, p_id, v_email) is null,
    'listed_email_masked', v_masked,
    'code_available', v_code);
exception when no_data_found then
  return jsonb_build_object('domain_match', false, 'domain_instant', false, 'listed_email_masked', null, 'code_available', false);
end;
$$;
