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
  select case when lower(btrim(coalesce(p_email, ''))) ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    then left(lower(btrim(p_email)), 1) || '***@' || substring(lower(btrim(p_email)) from '@([^@]+)$') end;
$$;
grant execute on function public.listing_claim_mask_email(text) to anon, authenticated;

create function public.request_listing_claim_code(p_type text, p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid(); v_listing jsonb; v_email text; v_token text; v_id uuid; v_link text;
  v_name text; v_plain text;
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
        || '<p>If it was not you, open the link and choose “This wasn''t me”, or ignore this email.</p>',
      'text', 'A queer.guide member asked to manage the listing ' || v_plain || ', which shows this email address. '
        || 'If that was you, open this link within 24 hours, signed in with the same account: ' || v_link
        || ' If it was not you, open the link and choose "This wasn''t me", or ignore this email.',
      'headers', '{}'::jsonb),
    'listing_claim_code',
    now() + interval '24 hours',
    null);
  return jsonb_build_object('masked_email', public.listing_claim_mask_email(v_email), 'expires_at', now() + interval '24 hours');
end;
$$;
revoke all on function public.request_listing_claim_code(text, uuid) from public, anon;
grant execute on function public.request_listing_claim_code(text, uuid) to authenticated;
