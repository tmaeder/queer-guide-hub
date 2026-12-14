-- Listing claims: prove control of the listing's website.
--
-- A signed-in claimant of a venue, organization or hotel gets a personal code
-- (listing_claim_website_code) and places it on the listing's website, either as
-- <meta name="queerguide-verification" content="CODE"> in the <head> of the listing's
-- website page or in https://<host>/.well-known/queerguide-verification.txt. The edge
-- function listing-website-proof fetches the site and, on a match, calls
-- verify_listing_claim_by_website with the service role and the website it fetched.
-- The claim is verified at once unless listing_claim_website_review_reason gives a
-- reason; then it is pending for admin review with that reason. Reasons: the website is
-- a page on a shared host (not a root URL, the domain-claim rule), the host is a shared
-- platform (social, link-in-bio, site builder), the listing is safety-gated, its website
-- changed in the last 30 days, or it already has a verified owner.
--
-- Websites on a shared platform are not offered at all: a code there proves control of
-- an account on someone else's site, not of the listing's website.
--
-- The four service RPCs are granted to service_role only and also check the caller in
-- their body, so a later grant to clients does not open them.
--
-- Known limits:
-- * "Website changed in the last 30 days" reads content_revisions. Its system rows are
--   pruned after 21 days, so for machine edits the effective window is 21 days, and
--   nothing is recorded while content_versioned_tables.enabled is false. Both cases fail
--   open (the claim can be verified instantly). Same documented limit as the domain and
--   listed-email paths (99991797180082, 99991797183152).
-- * The fetch runs in the edge function; this file trusts that it found the code. It
--   does check that the website fetched is still the listing's website.
-- * Checks are limited to 10 per account and 20 per listing per hour
--   (listing_claim_website_check_allowed).

create table public.listing_claim_website_codes (
  entity_type text not null check (entity_type in ('organizations','venues','hotels')),
  entity_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  code text not null unique,
  created_at timestamptz not null default now(),
  checked_at timestamptz,
  check_result text,
  primary key (entity_type, entity_id, user_id)
);
create index listing_claim_website_codes_user on public.listing_claim_website_codes(user_id);
alter table public.listing_claim_website_codes enable row level security;
revoke all on public.listing_claim_website_codes from public, anon, authenticated;

create table public.listing_claim_website_checks (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  entity_type text not null,
  entity_id uuid not null,
  created_at timestamptz not null default now()
);
create index listing_claim_website_checks_user on public.listing_claim_website_checks(user_id, created_at desc);
create index listing_claim_website_checks_listing on public.listing_claim_website_checks(entity_type, entity_id, created_at desc);
alter table public.listing_claim_website_checks enable row level security;
revoke all on public.listing_claim_website_checks from public, anon, authenticated;

-- True for service_role JWT claims, or a direct database session (cron, migrations) with no
-- JWT claims that is neither PostgREST's login role nor a client role. Same rule as the
-- outreach caller helper.
create function public.listing_claim_website_service_caller()
returns boolean language plpgsql stable set search_path = '' as $$
declare v_claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
begin
  if v_claims->>'role' = 'service_role' then return true; end if;
  return v_claims is null and session_user <> 'authenticator'
    and coalesce(current_setting('role', true), 'none') not in ('anon', 'authenticated');
end;
$$;
revoke all on function public.listing_claim_website_service_caller() from public, anon, authenticated;

-- The website's host as written (www kept), or null. A backslash anywhere makes it null:
-- browsers and parsers disagree on it ("site.example\@evil.example").
create function public.listing_claim_website_full_host(p_website text)
returns text language sql immutable set search_path = '' as $$
  select case when strpos(coalesce(p_website, ''), '\') = 0 then
    nullif(regexp_replace(regexp_replace(regexp_replace(lower(btrim(coalesce(p_website, ''))),
      '^[a-z][a-z0-9+.-]*://', ''), '^[^/@]*@', ''), '[/?#:].*$', ''), '') end;
$$;
revoke all on function public.listing_claim_website_full_host(text) from public, anon, authenticated;

-- Hosts where many unrelated accounts share one domain: a code there proves an account,
-- not the listing's website. The one list; subdomains included.
create function public.listing_claim_shared_platform_host(p_host text)
returns boolean language sql immutable set search_path = '' as $$
  select exists (
    select 1 from unnest(array[
      'facebook.com','instagram.com','linktr.ee','x.com','twitter.com','tiktok.com','youtube.com',
      'sites.google.com','linkin.bio','wixsite.com','carrd.co','github.io','blogspot.com','wordpress.com',
      'webflow.io','squarespace.com','myshopify.com','notion.site']) d
    where lower(rtrim(coalesce(p_host, ''), '.')) = d or lower(rtrim(coalesce(p_host, ''), '.')) like '%.' || d);
$$;
revoke all on function public.listing_claim_shared_platform_host(text) from public, anon, authenticated;

-- Same normalisation on both sides of the "is this still the listing's website" check.
create function public.listing_claim_website_normalised(p_website text)
returns text language sql immutable set search_path = '' as $$
  select lower(btrim(coalesce(p_website, '')));
$$;
revoke all on function public.listing_claim_website_normalised(text) from public, anon, authenticated;

-- NULL means a code found on the website verifies at once; otherwise why an admin must review.
create function public.listing_claim_website_review_reason(p_type text, p_id uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare v_website text; v_host text; v_gated boolean; v_reasons text[] := '{}';
begin
  v_website := btrim(coalesce(public.listing_owner_snapshot(p_type, p_id)->'values'->>'website', ''));
  v_host := public.listing_claim_website_full_host(v_website);
  if not public.listing_claim_website_is_root(v_website) then
    v_reasons := array_append(v_reasons, 'website is a page on a shared host');
  end if;
  if public.listing_claim_shared_platform_host(v_host) then
    v_reasons := array_append(v_reasons, 'website is on a shared platform');
  end if;
  execute format('select (to_jsonb(t)->>''safety_gated'')::boolean from public.%I t where id = $1', p_type) into v_gated using p_id;
  if coalesce(v_gated, false) then v_reasons := array_append(v_reasons, 'listing is in a high-risk country'); end if;
  if exists (select 1 from public.content_revisions r where r.source_table = p_type and r.source_id = p_id
      and 'website' = any(r.changed_fields) and r.created_at > now() - interval '30 days') then
    v_reasons := array_append(v_reasons, 'website changed recently');
  end if;
  if exists (select 1 from public.listing_owner_claims where entity_type = p_type and entity_id = p_id and status = 'verified') then
    v_reasons := array_append(v_reasons, 'listing already has a verified owner');
  end if;
  return nullif(array_to_string(v_reasons, '; '), '');
end;
$$;
revoke all on function public.listing_claim_website_review_reason(text, uuid) from public, anon, authenticated;

create function public.listing_claim_website_code(p_type text, p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_listing jsonb; v_website text; v_host text; v_gated boolean;
  v_row public.listing_claim_website_codes;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if p_type not in ('organizations','venues','hotels') then
    raise exception 'Website verification is not available for this listing type' using errcode = '22023';
  end if;
  if not exists (select 1 from auth.users where id = v_uid and email_confirmed_at is not null) then
    raise exception 'Verify your account email before requesting ownership' using errcode = '42501';
  end if;
  v_listing := public.listing_owner_snapshot(p_type, p_id);
  v_website := btrim(coalesce(v_listing->'values'->>'website', ''));
  v_host := public.listing_claim_website_full_host(v_website);
  if v_host is null or v_host not like '%.%' then
    raise exception 'This listing has no website' using errcode = '22023';
  end if;
  if public.listing_claim_shared_platform_host(v_host) then
    raise exception 'Website verification is not available for websites on a shared platform' using errcode = '22023';
  end if;
  execute format('select (to_jsonb(t)->>''safety_gated'')::boolean from public.%I t where id = $1', p_type) into v_gated using p_id;
  if coalesce(v_gated, false) then
    raise exception 'Website verification is not available for this listing' using errcode = '22023';
  end if;
  if exists (select 1 from public.listing_owner_claims where entity_type = p_type and entity_id = p_id and status = 'verified') then
    raise exception 'Listing already has a verified owner';
  end if;
  if exists (select 1 from public.listing_owner_claims where entity_type = p_type and entity_id = p_id
      and user_id = v_uid and status in ('rejected','revoked')) then
    raise exception 'This claim was declined or revoked; contact support';
  end if;
  insert into public.listing_claim_website_codes(entity_type, entity_id, user_id, code)
    values (p_type, p_id, v_uid, 'qg-' || encode(extensions.gen_random_bytes(12), 'hex'))
    on conflict (entity_type, entity_id, user_id) do nothing;
  select * into v_row from public.listing_claim_website_codes where entity_type = p_type and entity_id = p_id and user_id = v_uid;
  return jsonb_build_object(
    'code', v_row.code,
    'website', v_website,
    'meta_tag', '<meta name="queerguide-verification" content="' || v_row.code || '">',
    'well_known_url', 'https://' || v_host || '/.well-known/queerguide-verification.txt',
    'needs_review', public.listing_claim_website_review_reason(p_type, p_id) is not null,
    'last_check', case when v_row.checked_at is not null
      then jsonb_build_object('at', v_row.checked_at, 'result', v_row.check_result) end);
end;
$$;
revoke all on function public.listing_claim_website_code(text, uuid) from public, anon;
grant execute on function public.listing_claim_website_code(text, uuid) to authenticated;

-- Service: the code and the listing website the edge function must fetch.
create function public.listing_claim_website_code_for(p_type text, p_id uuid, p_user uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_code text;
begin
  if not public.listing_claim_website_service_caller() then raise exception 'Service role required' using errcode = '42501'; end if;
  select code into v_code from public.listing_claim_website_codes where entity_type = p_type and entity_id = p_id and user_id = p_user;
  if v_code is null then raise exception 'No verification code for this listing' using errcode = 'P0002'; end if;
  return jsonb_build_object('code', v_code,
    'website', btrim(coalesce(public.listing_owner_snapshot(p_type, p_id)->'values'->>'website', '')));
end;
$$;

-- Service: takes one check slot (10 per account and 20 per listing per hour); false when none is left.
create function public.listing_claim_website_check_allowed(p_user uuid, p_type text, p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.listing_claim_website_service_caller() then raise exception 'Service role required' using errcode = '42501'; end if;
  -- Fixed lock order: account, then listing.
  perform pg_advisory_xact_lock(hashtextextended('website-check-user:' || p_user::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('website-check-listing:' || p_type || ':' || p_id::text, 0));
  if (select count(*) from public.listing_claim_website_checks where user_id = p_user
      and created_at > now() - interval '1 hour') >= 10
     or (select count(*) from public.listing_claim_website_checks where entity_type = p_type and entity_id = p_id
      and created_at > now() - interval '1 hour') >= 20 then
    return false;
  end if;
  insert into public.listing_claim_website_checks(user_id, entity_type, entity_id) values (p_user, p_type, p_id);
  return true;
end;
$$;

-- Service: records a failed check so the claim form can show the last result.
create function public.record_listing_claim_website_check(p_type text, p_id uuid, p_user uuid, p_result text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.listing_claim_website_service_caller() then raise exception 'Service role required' using errcode = '42501'; end if;
  if p_result is null or p_result not in ('not_found','fetch_failed','unsafe_url') then
    raise exception 'Unknown check result' using errcode = '22023';
  end if;
  update public.listing_claim_website_codes set checked_at = now(), check_result = p_result
    where entity_type = p_type and entity_id = p_id and user_id = p_user;
end;
$$;

-- Service: the edge function found the code on the website. Creates or upgrades the claim.
create function public.verify_listing_claim_by_website(p_type text, p_id uuid, p_user uuid, p_method text, p_website text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_email text; v_listing jsonb; v_website text; v_host text; v_evidence text;
  v_reason text; v_status text; v_id uuid; v_old public.listing_owner_claims; v_note text;
begin
  if not public.listing_claim_website_service_caller() then raise exception 'Service role required' using errcode = '42501'; end if;
  if p_method is null or p_method not in ('meta','file') then raise exception 'Unknown method' using errcode = '22023'; end if;
  if p_type not in ('organizations','venues','hotels') then
    raise exception 'Website verification is not available for this listing type' using errcode = '22023';
  end if;
  if not exists (select 1 from public.listing_claim_website_codes where entity_type = p_type and entity_id = p_id and user_id = p_user) then
    raise exception 'No verification code for this listing' using errcode = 'P0002';
  end if;
  select email into v_email from auth.users where id = p_user and email_confirmed_at is not null;
  if v_email is null then raise exception 'Verify your account email before requesting ownership' using errcode = '42501'; end if;
  v_listing := public.listing_owner_snapshot(p_type, p_id);
  v_website := btrim(coalesce(v_listing->'values'->>'website', ''));
  v_host := public.listing_claim_website_full_host(v_website);
  if v_host is null then raise exception 'This listing has no website' using errcode = '22023'; end if;
  -- The code was found on p_website; it must still be the listing's website.
  if public.listing_claim_website_normalised(p_website) is distinct from public.listing_claim_website_normalised(v_website) then
    raise exception 'The listing website changed; check again' using errcode = 'P0002';
  end if;
  v_evidence := case when v_website ~* '^https?://' then regexp_replace(v_website, '^http://', 'https://', 'i')
    else 'https://' || v_website end;
  if v_evidence !~ '^https://[^[:space:]]+$' or length(v_evidence) > 2000 then v_evidence := 'https://' || v_host; end if;

  perform pg_advisory_xact_lock(hashtextextended(p_type || ':' || p_id::text, 0));
  select * into v_old from public.listing_owner_claims where entity_type = p_type and entity_id = p_id and user_id = p_user;
  if found and v_old.status = 'verified' then
    update public.listing_claim_website_codes set checked_at = now(), check_result = 'verified'
      where entity_type = p_type and entity_id = p_id and user_id = p_user;
    return jsonb_build_object('claim_id', v_old.id, 'status', 'verified', 'review_reason', null);
  end if;

  v_reason := public.listing_claim_website_review_reason(p_type, p_id);
  v_status := case when v_reason is null then 'verified' else 'pending' end;
  if v_status = 'pending' and (v_old.id is null or v_old.status = 'withdrawn')
     and (select count(*) from public.listing_owner_claims where user_id = p_user and status = 'pending') >= 20 then
    raise exception 'Finish your pending claims before submitting more';
  end if;
  v_note := format('Confirmed control of the listing website (%s).', p_method)
    || coalesce(' Needs review: ' || v_reason || '.', '');

  insert into public.listing_owner_claims(entity_type, entity_id, user_id, contact_email, listing_name,
      evidence_url, evidence_notes, status, review_notes, reviewed_at)
  values (p_type, p_id, p_user, v_email, v_listing->>'name', v_evidence, v_note, v_status,
      case when v_status = 'verified' then 'Verified automatically: the verification code was found on the listing website.' end,
      case when v_status = 'verified' then now() end)
  on conflict (entity_type, entity_id, user_id) do update
    set status = excluded.status,
        -- a pending manual claim keeps its own evidence; the website confirmation is added to it
        evidence_url = case when listing_owner_claims.status = 'pending' then listing_owner_claims.evidence_url else excluded.evidence_url end,
        evidence_notes = case when listing_owner_claims.status = 'pending'
          then left(listing_owner_claims.evidence_notes || E'\n' || excluded.evidence_notes, 4000) else excluded.evidence_notes end,
        contact_email = excluded.contact_email, review_notes = excluded.review_notes,
        reviewed_by = null, reviewed_at = excluded.reviewed_at, updated_at = now()
    where listing_owner_claims.status in ('pending', 'withdrawn')
  returning id into v_id;
  -- A rejected or revoked claimant stays refused: an admin decision is not overridden by automation.
  if v_id is null then raise exception 'This claim was declined or revoked; contact support'; end if;

  update public.listing_claim_website_codes set checked_at = now(), check_result = v_status
    where entity_type = p_type and entity_id = p_id and user_id = p_user;
  insert into public.listing_owner_audit(claim_id, actor_id, action, changes)
    values (v_id, p_user, case when v_status = 'verified' then 'verified_by_website' else 'requested_by_website' end,
      jsonb_build_object('method', p_method, 'website', v_website, 'review_reason', v_reason,
        'previous_status', v_old.status, 'previous_evidence_url', v_old.evidence_url, 'previous_evidence_notes', v_old.evidence_notes));
  return jsonb_build_object('claim_id', v_id, 'status', v_status, 'review_reason', v_reason);
end;
$$;

revoke all on function public.listing_claim_website_code_for(text, uuid, uuid),
  public.listing_claim_website_check_allowed(uuid, text, uuid),
  public.record_listing_claim_website_check(text, uuid, uuid, text),
  public.verify_listing_claim_by_website(text, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.listing_claim_website_code_for(text, uuid, uuid),
  public.listing_claim_website_check_allowed(uuid, text, uuid),
  public.record_listing_claim_website_check(text, uuid, uuid, text),
  public.verify_listing_claim_by_website(text, uuid, uuid, text, text) to service_role;

-- Restated from 99991797183152; adds website_proof_available. Grants are unchanged by CREATE OR REPLACE.
create or replace function public.listing_ownership_options(p_type text, p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_email text; v_match boolean; v_listing jsonb; v_listed text; v_masked text; v_gated boolean; v_code boolean;
  v_web boolean; v_owned boolean;
begin
  if p_type not in ('organizations','venues','hotels') then
    return jsonb_build_object('domain_match', false, 'domain_instant', false, 'listed_email_masked', null, 'code_available', false,
      'website_proof_available', false);
  end if;
  v_listing := public.listing_owner_snapshot(p_type, p_id);
  execute format('select (to_jsonb(t)->>''safety_gated'')::boolean from public.%I t where id = $1', p_type) into v_gated using p_id;
  v_listed := lower(btrim(coalesce(v_listing->'values'->>'email', '')));
  -- A gated listing neither offers a link nor reveals its address.
  v_masked := case when coalesce(v_gated, false) then null else public.listing_claim_mask_email(v_listed) end;
  select email into v_email from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if v_email is null then
    return jsonb_build_object('domain_match', false, 'domain_instant', false, 'listed_email_masked', v_masked, 'code_available', false,
      'website_proof_available', false);
  end if;
  v_match := public.listing_claim_domain_matches(v_email, v_listing->'values'->>'website');
  v_owned := exists (select 1 from public.listing_owner_claims where entity_type = p_type and entity_id = p_id and status = 'verified');
  v_code := v_masked is not null
    and not v_owned
    and not exists (select 1 from public.listing_claim_invitations where email = v_listed and status = 'declined'
      and responded_at > now() - interval '90 days');
  v_web := not coalesce(v_gated, false) and not v_owned
    and coalesce(public.listing_claim_website_full_host(v_listing->'values'->>'website') like '%.%', false)
    and not public.listing_claim_shared_platform_host(public.listing_claim_website_full_host(v_listing->'values'->>'website'));
  return jsonb_build_object(
    'domain_match', v_match,
    'domain_instant', v_match and public.listing_claim_domain_review_reason(p_type, p_id, v_email) is null,
    'listed_email_masked', v_masked,
    'code_available', v_code,
    'website_proof_available', v_web);
exception when no_data_found then
  return jsonb_build_object('domain_match', false, 'domain_instant', false, 'listed_email_masked', null, 'code_available', false,
    'website_proof_available', false);
end;
$$;
