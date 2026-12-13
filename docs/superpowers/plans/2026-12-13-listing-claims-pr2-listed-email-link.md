# Listing claims PR 2: "email a link to the listed address" and `/claim/:token`

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A signed-in claimant can have queer.guide email a one-time link to the address published on a venue, organization or hotel; opening that link proves control of the inbox and creates the ownership claim (verified instantly when the published address is trustworthy, pending otherwise).

**Architecture:** One migration adds `listing_claim_invitations` (hashed tokens, the table PR 3's outreach reuses) and four RPCs: `request_listing_claim_code` (creates the token and queues the email in SQL, with the raw token only in the email), `get_listing_claim_invitation` and `decline_listing_claim_invitation` (anon), `accept_listing_claim_invitation` (signed-in). Trust is recomputed at accept time with PR 1's `listing_claim_domain_matches` + `listing_claim_domain_review_reason`, plus a "listing email changed in the last 30 days" check. `listing_ownership_options` gains `listed_email_masked` and `code_available`. The frontend adds a button to the claim form and a public `/claim/:token` page modelled on `src/pages/GroupInviteAccept.tsx`.

**Tech Stack:** PostgreSQL 17 (pgcrypto in schema `extensions`), React 19, TanStack Query, react-i18next, vitest, the isolated harness `supabase/tests/isolated/run_listing_owner_management.py`.

**Spec deviations (`docs/superpowers/specs/2026-12-13-listing-claim-invitations-design.md`):**
- The spec puts `/claim/:token` in PR 3. Path B is useless without it, so it moves here. PR 3 keeps the admin outreach batches, cap and auto-pause.
- Self-service links expire after **24 hours** (spec: 30 days, which stays for outreach). The claimant is waiting at the screen; a short life limits a leaked link.
- A self-service link can only be accepted by the account that requested it.
- "This wasn't me" on a self-service link does not flag the listing's email (the address is correct; the request was not). It blocks further self-service links to that address for 90 days.
- The raw token appears in `email_outbox.payload` (the email body). Accepted: the outbox is service-role only and the token is single-use with a 24-hour life.

---

## File map

| File | Change |
|---|---|
| `supabase/migrations/<version>_listing_claim_invitations.sql` | Create |
| `supabase/tests/listing_claim_invitations.sql` | Create |
| `supabase/tests/isolated/run_listing_owner_management.py` | Modify: pgcrypto, new migration + checks |
| `src/hooks/useListingOwnership.ts` | Modify: options type, `requestCode` action |
| `src/hooks/useListingClaimInvitation.ts` | Create |
| `src/components/hub/modules/ListingsModule.tsx` | Modify: "Email a link" block |
| `src/pages/ClaimInvitation.tsx` | Create |
| `src/routes.tsx` | Modify: `claim/:token` route |
| `functions/_lib/appRoutes.json` | Regenerated |
| `src/components/hub/__tests__/ListingsModule.test.tsx` | Modify |
| `src/pages/__tests__/ClaimInvitation.test.tsx` | Create |
| `src/i18n/locales/*.json`, `public/locales/*.json` | Modify |

---

### Task 1: Migration scaffold and harness wiring

- [ ] **Step 1: Allocate the version**

Run: `node scripts/next-migration-version.mjs --create listing_claim_invitations`
Expected: prints `supabase/migrations/9999179xxxxxxx_listing_claim_invitations.sql`. That path is `<migration>` below.

- [ ] **Step 2: Header**

Replace the file contents with:

```sql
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
```

- [ ] **Step 3: Harness**

In `supabase/tests/isolated/run_listing_owner_management.py`:

(a) Append to the end of the `SCHEMA` string (before its closing `"""`):

```sql
create schema extensions;
create extension pgcrypto with schema extensions;
update public.venues set email='Info@Test-Venue.example' where slug='test-venue';
update public.hotels set email='frontdesk@gmail.com' where slug='test-hotel';
```

(b) Where the runner concatenates migrations and checks, add after the existing `*_listing_owner_domain_claims.sql` and its checks:

```python
        migration += next(migrations_dir.glob('*_listing_claim_invitations.sql')).read_text()
```

```python
        checks += (ROOT / 'supabase/tests/listing_claim_invitations.sql').read_text()
```

(c) Create `supabase/tests/listing_claim_invitations.sql` containing only:

```sql
-- Checks for the listing_claim_invitations migration. Run by supabase/tests/isolated/run_listing_owner_management.py.
```

Note: the earlier domain-claim checks set the venue website to `https://test-venue.example/` inside rolled-back blocks; the committed SCHEMA keeps `https://test-venue.example/home`. Task 2's tests set the website they need inside their own rolled-back blocks.

- [ ] **Step 4: Run**

Run: `python3 supabase/tests/isolated/run_listing_owner_management.py`
Expected: `PASS: ...`. If the earlier domain-claim checks now fail because of the new `email` values, fix the fixture in this task (keep the email on the hotel, move it), never the assertion.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/*_listing_claim_invitations.sql supabase/tests/listing_claim_invitations.sql supabase/tests/isolated/run_listing_owner_management.py
git commit -m "Listing claims: scaffold listed-email invitation migration"
```

---

### Task 2: Table, helpers and `request_listing_claim_code`

- [ ] **Step 1: Failing checks**

Append to `supabase/tests/listing_claim_invitations.sql`:

```sql
do $$begin
  if public.listing_claim_mask_email('Info@Test-Venue.example') <> 'i***@test-venue.example' then
    raise exception 'mask wrong: %', public.listing_claim_mask_email('Info@Test-Venue.example'); end if;
  if public.listing_claim_mask_email('a@b.example') <> 'a***@b.example' then raise exception 'short mask wrong'; end if;
  if public.listing_claim_mask_email('nope') is not null then raise exception 'mask of a non-email should be null'; end if;
end$$;

begin;
delete from public.test_email_log;
update public.venues set website='https://test-venue.example/' where slug='test-venue';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare r jsonb; v_text text; v_token text; v_hash text;begin
  r := public.request_listing_claim_code('venues','10000000-0000-0000-0000-000000000001');
  if r->>'masked_email' <> 'i***@test-venue.example' then raise exception 'masked email %', r; end if;
  if r ? 'token' then raise exception 'raw token returned to the caller'; end if;
  select payload->>'text' into v_text from public.test_email_log where template='listing_claim_code';
  if v_text is null then raise exception 'no code email queued'; end if;
  v_token := substring(v_text from '/claim/([0-9a-f]{64})');
  if v_token is null then raise exception 'no token link in email text: %', v_text; end if;
  select token_hash into v_hash from public.listing_claim_invitations where requested_by='00000000-0000-0000-0000-000000000001';
  if v_hash <> encode(sha256(convert_to(v_token,'UTF8')),'hex') then raise exception 'stored hash is not sha256 of the token'; end if;
  if exists(select 1 from public.listing_claim_invitations where token_hash = v_token) then raise exception 'raw token stored'; end if;
  if (select recipient from public.test_email_log where template='listing_claim_code') <> 'info@test-venue.example' then
    raise exception 'code email not sent to the normalised listed address'; end if;
end$$;
-- Rate limit: three per user per day.
do $$declare i int;begin
  for i in 1..2 loop perform public.request_listing_claim_code('venues','10000000-0000-0000-0000-000000000001'); end loop;
  begin
    perform public.request_listing_claim_code('venues','10000000-0000-0000-0000-000000000001');
    raise exception 'fourth link in a day was allowed';
  exception when others then if sqlerrm not like '%Too many%' then raise; end if; end;
end$$;
-- No published email.
do $$begin
  begin
    perform public.request_listing_claim_code('organizations','10000000-0000-0000-0000-000000000001');
    raise exception 'link sent for a listing with no email';
  exception when invalid_parameter_value then null; end;
end$$;
-- Events are not supported.
do $$begin
  begin
    perform public.request_listing_claim_code('events','10000000-0000-0000-0000-000000000001');
    raise exception 'link sent for an event';
  exception when invalid_parameter_value then null; end;
end$$;
rollback;

-- Anonymous callers cannot request; the table is closed to clients.
do $$begin
  if has_function_privilege('anon','public.request_listing_claim_code(text,uuid)','execute')
    or has_table_privilege('authenticated','public.listing_claim_invitations','insert')
    or has_table_privilege('anon','public.listing_claim_invitations','select') then
    raise exception 'invitation privileges leaked'; end if;
end$$;
```

- [ ] **Step 2: Run to see it fail**

Run: `python3 supabase/tests/isolated/run_listing_owner_management.py`
Expected: FAIL with `function public.listing_claim_mask_email(unknown) does not exist`.

- [ ] **Step 3: Implement**

Append to `<migration>`:

```sql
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
```

- [ ] **Step 4: Run to see it pass**

Run: `python3 supabase/tests/isolated/run_listing_owner_management.py`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/*_listing_claim_invitations.sql supabase/tests/listing_claim_invitations.sql
git commit -m "Listing claims: email a one-time link to the listed address"
```

---

### Task 3: Read, accept and decline

- [ ] **Step 1: Failing checks**

Append to `supabase/tests/listing_claim_invitations.sql`. The helper block extracts the token the same way Task 2 does; each block is self-contained.

```sql
-- Accept: trustworthy listed address -> verified; anon read shows the listing.
begin;
delete from public.test_email_log;
update public.venues set website='https://test-venue.example/' where slug='test-venue';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.request_listing_claim_code('venues','10000000-0000-0000-0000-000000000001');
reset role;
select set_config('test.token', substring((select payload->>'text' from public.test_email_log where template='listing_claim_code') from '/claim/([0-9a-f]{64})'), true);
set local role anon;
do $$declare r jsonb;begin
  r := public.get_listing_claim_invitation(current_setting('test.token'));
  if r->>'status' <> 'sent' or r->>'listing_name' <> 'Test venue' or r->>'masked_email' <> 'i***@test-venue.example' then
    raise exception 'anon read wrong: %', r; end if;
  if r ? 'email' then raise exception 'anon read exposes the full email'; end if;
  if public.get_listing_claim_invitation(repeat('0',64))->>'status' <> 'invalid' then raise exception 'unknown token not invalid'; end if;
end$$;
reset role;
set local role authenticated;
-- Another account cannot use a self-service link.
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$begin
  begin
    perform public.accept_listing_claim_invitation(current_setting('test.token'));
    raise exception 'another account accepted a self-service link';
  exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare r jsonb;begin
  r := public.accept_listing_claim_invitation(current_setting('test.token'));
  if r->>'status' <> 'verified' then raise exception 'trusted listed email not verified: %', r; end if;
  perform public.get_owned_listing((r->>'claim_id')::uuid);
  if not exists(select 1 from public.listing_owner_audit where claim_id=(r->>'claim_id')::uuid and action='verified_by_listed_email') then
    raise exception 'accept not audited'; end if;
  begin
    perform public.accept_listing_claim_invitation(current_setting('test.token'));
    raise exception 'token accepted twice';
  exception when others then if sqlerrm not like '%no longer valid%' then raise; end if; end;
end$$;
rollback;

-- Accept: freemail listed address -> pending with the reason.
begin;
delete from public.test_email_log;
update public.hotels set website='https://test-hotel.example/' where slug='test-hotel';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.request_listing_claim_code('hotels','10000000-0000-0000-0000-000000000001');
reset role;
select set_config('test.token', substring((select payload->>'text' from public.test_email_log where template='listing_claim_code') from '/claim/([0-9a-f]{64})'), true);
set local role authenticated;
do $$declare r jsonb; v_notes text;begin
  r := public.accept_listing_claim_invitation(current_setting('test.token'));
  if r->>'status' <> 'pending' then raise exception 'freemail listed email verified instantly: %', r; end if;
  select evidence_notes into v_notes from public.listing_owner_claims where id=(r->>'claim_id')::uuid;
  if v_notes not like '%frontdesk@gmail.com%' then raise exception 'notes do not name the listed email: %', v_notes; end if;
end$$;
rollback;

-- Listing email changed recently -> pending even with a matching domain.
begin;
delete from public.test_email_log;
update public.venues set website='https://test-venue.example/' where slug='test-venue';
insert into public.content_revisions(source_table, source_id, changed_fields, created_at)
  values ('venues','10000000-0000-0000-0000-000000000001', array['email'], now() - interval '2 days');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.request_listing_claim_code('venues','10000000-0000-0000-0000-000000000001');
reset role;
select set_config('test.token', substring((select payload->>'text' from public.test_email_log where template='listing_claim_code') from '/claim/([0-9a-f]{64})'), true);
set local role authenticated;
do $$declare r jsonb;begin
  r := public.accept_listing_claim_invitation(current_setting('test.token'));
  if r->>'status' <> 'pending' then raise exception 'recently changed listing email verified instantly: %', r; end if;
end$$;
rollback;

-- Expired and declined links.
begin;
delete from public.test_email_log;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.request_listing_claim_code('venues','10000000-0000-0000-0000-000000000001');
reset role;
select set_config('test.token', substring((select payload->>'text' from public.test_email_log where template='listing_claim_code') from '/claim/([0-9a-f]{64})'), true);
update public.listing_claim_invitations set expires_at = now() - interval '1 minute';
set local role anon;
do $$begin
  if public.get_listing_claim_invitation(current_setting('test.token'))->>'status' <> 'expired' then raise exception 'expired link not reported'; end if;
end$$;
reset role;
update public.listing_claim_invitations set expires_at = now() + interval '1 hour';
set local role anon;
do $$begin
  if public.decline_listing_claim_invitation(current_setting('test.token'))->>'status' <> 'declined' then raise exception 'decline failed'; end if;
end$$;
reset role;
set local role authenticated;
do $$begin
  begin
    perform public.request_listing_claim_code('venues','10000000-0000-0000-0000-000000000001');
    raise exception 'link sent to an address that declined';
  exception when others then if sqlerrm not like '%asked us not to send%' then raise; end if; end;
end$$;
rollback;

do $$begin
  if not has_function_privilege('anon','public.get_listing_claim_invitation(text)','execute')
    or not has_function_privilege('anon','public.decline_listing_claim_invitation(text)','execute')
    or has_function_privilege('anon','public.accept_listing_claim_invitation(text)','execute') then
    raise exception 'invitation RPC grants wrong'; end if;
end$$;
```

- [ ] **Step 2: Run to see it fail**

Run: `python3 supabase/tests/isolated/run_listing_owner_management.py`
Expected: FAIL with `function public.get_listing_claim_invitation(text) does not exist`.

- [ ] **Step 3: Implement**

Append to `<migration>`:

```sql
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
  v_reason text; v_status text; v_host text; v_id uuid;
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
  v_reason := public.listing_claim_listed_email_review_reason(v.entity_type, v.entity_id, v.email);
  if exists (select 1 from public.listing_owner_claims where entity_type = v.entity_type and entity_id = v.entity_id and status = 'verified') then
    v_reason := concat_ws('; ', v_reason, 'listing already has a verified owner');
  end if;
  v_status := case when v_reason is null then 'verified' else 'pending' end;
  v_host := coalesce(public.listing_claim_website_host(v_listing->'values'->>'website'), 'queer.guide');

  insert into public.listing_owner_claims(entity_type, entity_id, user_id, contact_email, listing_name,
      evidence_url, evidence_notes, status, review_notes, reviewed_at)
  values (v.entity_type, v.entity_id, v_uid, v_email, v_listing->>'name', 'https://' || v_host,
      format('Confirmed control of the listed email %s through a queer.guide link.', v.email)
        || coalesce(' Needs review: ' || v_reason || '.', ''),
      v_status,
      case when v_status = 'verified' then 'Verified automatically: confirmed the listed email, which uses the listing website''s domain.' end,
      case when v_status = 'verified' then now() end)
  on conflict (entity_type, entity_id, user_id) do update
    set status = excluded.status, evidence_url = excluded.evidence_url, evidence_notes = excluded.evidence_notes,
        contact_email = excluded.contact_email, review_notes = excluded.review_notes,
        reviewed_by = null, reviewed_at = excluded.reviewed_at, updated_at = now()
    where listing_owner_claims.status in ('pending', 'withdrawn')
  returning id into v_id;
  if v_id is null then raise exception 'This claim was declined or revoked; contact support'; end if;

  update public.listing_claim_invitations set status = 'claimed', claim_id = v_id, responded_at = now() where id = v.id;
  insert into public.listing_owner_audit(claim_id, actor_id, action, changes)
    values (v_id, v_uid, case when v_status = 'verified' then 'verified_by_listed_email' else 'requested_by_listed_email' end,
      jsonb_build_object('invitation_id', v.id, 'listed_email', v.email, 'review_reason', v_reason));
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
```

- [ ] **Step 4: Run to see it pass**

Run: `python3 supabase/tests/isolated/run_listing_owner_management.py`
Expected: PASS. (The harness's `content_revisions` stub from PR 1 must accept the insert in the third block; if it has NOT NULL columns without defaults, add the missing values in the test insert.)

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/*_listing_claim_invitations.sql supabase/tests/listing_claim_invitations.sql
git commit -m "Listing claims: open, accept and decline listed-email links"
```

---

### Task 4: Options carry the listed email

- [ ] **Step 1: Failing checks**

Append to `supabase/tests/listing_claim_invitations.sql`:

```sql
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare r jsonb;begin
  r := public.listing_ownership_options('venues','10000000-0000-0000-0000-000000000001');
  if r->>'listed_email_masked' <> 'i***@test-venue.example' or (r->>'code_available')::boolean is not true then
    raise exception 'options missing listed email: %', r; end if;
  if r ? 'domain_match' is false or r ? 'domain_instant' is false then raise exception 'options lost PR 1 keys: %', r; end if;
  r := public.listing_ownership_options('organizations','10000000-0000-0000-0000-000000000001');
  if (r->>'code_available')::boolean or r->>'listed_email_masked' is not null then
    raise exception 'options offered a link for a listing without email: %', r; end if;
end$$;
rollback;
```

- [ ] **Step 2: Run to see it fail**

Expected: FAIL with `options missing listed email`.

- [ ] **Step 3: Implement**

Append to `<migration>` (restates PR 1's function with two more keys; same signature, so `create or replace` keeps the grants):

```sql
create or replace function public.listing_ownership_options(p_type text, p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_email text; v_match boolean; v_listing jsonb; v_listed text; v_masked text;
begin
  if p_type not in ('organizations','venues','hotels') then
    return jsonb_build_object('domain_match', false, 'domain_instant', false, 'listed_email_masked', null, 'code_available', false);
  end if;
  v_listing := public.listing_owner_snapshot(p_type, p_id);
  v_listed := lower(btrim(coalesce(v_listing->'values'->>'email', '')));
  v_masked := public.listing_claim_mask_email(v_listed);
  select email into v_email from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if v_email is null then
    return jsonb_build_object('domain_match', false, 'domain_instant', false, 'listed_email_masked', v_masked, 'code_available', false);
  end if;
  v_match := public.listing_claim_domain_matches(v_email, v_listing->'values'->>'website');
  return jsonb_build_object(
    'domain_match', v_match,
    'domain_instant', v_match and public.listing_claim_domain_review_reason(p_type, p_id, v_email) is null,
    'listed_email_masked', v_masked,
    'code_available', v_masked is not null);
exception when no_data_found then
  return jsonb_build_object('domain_match', false, 'domain_instant', false, 'listed_email_masked', null, 'code_available', false);
end;
$$;
```

- [ ] **Step 4: Run to see it pass**, then run the PR 1 checks too (same harness run). Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/*_listing_claim_invitations.sql supabase/tests/listing_claim_invitations.sql
git commit -m "Listing claims: options show the listed email"
```

- [ ] **Step 6: Controller-only — prod dry run** (the implementer skips this): run the whole `<migration>` plus a block that requests a code for a real venue as a real confirmed user and counts the queued `listing_claim_code` outbox rows, ending in `raise exception`, through the Supabase MCP `execute_sql` (project `xqeacpakadqfxjxjcewc`). Then confirm nothing remains.

---

### Task 5: Hooks

**Files:** `src/hooks/useListingOwnership.ts`, create `src/hooks/useListingClaimInvitation.ts`

- [ ] **Step 1: Extend the options type**

In `useListingOwnershipOptions`, replace the generic and the fallback:

```ts
export interface ListingOwnershipOptions {
  domain_match: boolean;
  domain_instant: boolean;
  listed_email_masked: string | null;
  code_available: boolean;
}

const NO_OPTIONS: ListingOwnershipOptions = {
  domain_match: false,
  domain_instant: false,
  listed_email_masked: null,
  code_available: false,
};
```

and in the query: `untypedRpc<ListingOwnershipOptions>(...)`, `return data ?? NO_OPTIONS;`.

- [ ] **Step 2: Add the `requestCode` action**

Add to the `OwnershipAction` union: `| { kind: 'requestCode'; type: OwnerListingType; id: string }` and put this branch first in the conditional chain:

```ts
        action.kind === 'requestCode'
          ? untypedRpc<{ masked_email: string; expires_at: string }>('request_listing_claim_code', {
              p_type: action.type,
              p_id: action.id,
            })
          : action.kind === 'domainClaim'
```

- [ ] **Step 3: Create `src/hooks/useListingClaimInvitation.ts`**

```ts
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { untypedRpc } from '@/integrations/supabase/untyped';
import type { OwnerListingType } from '@/lib/listingOwnership';

export interface ListingClaimInvitation {
  status: 'sent' | 'claimed' | 'declined' | 'bounced' | 'expired' | 'invalid';
  origin?: 'self_service' | 'outreach';
  entity_type?: OwnerListingType;
  listing_name?: string;
  listing_slug?: string | null;
  masked_email?: string | null;
  requires_requester?: boolean;
}

export function useListingClaimInvitation(token: string | undefined) {
  return useQuery({
    queryKey: ['listing-claim-invitation', token],
    enabled: Boolean(token),
    queryFn: async () => {
      const { data, error } = await untypedRpc<ListingClaimInvitation>('get_listing_claim_invitation', {
        p_token: token,
      });
      if (error) throw new Error(error.message);
      return data ?? { status: 'invalid' as const };
    },
  });
}

export function useListingClaimInvitationAction(token: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (kind: 'accept' | 'decline') => {
      const { data, error } = await untypedRpc<{ status: string; claim_id?: string }>(
        kind === 'accept' ? 'accept_listing_claim_invitation' : 'decline_listing_claim_invitation',
        { p_token: token },
      );
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['listing-claim-invitation', token] }),
        queryClient.invalidateQueries({ queryKey: ['listing-ownership'] }),
      ]);
    },
  });
}
```

- [ ] **Step 4: Typecheck and commit**

Run: `npm run typecheck` — Expected: no new errors (baseline ratchet).

```bash
git add src/hooks/useListingOwnership.ts src/hooks/useListingClaimInvitation.ts
git commit -m "Listing claims: hooks for listed-email links"
```

---

### Task 6: Claim form block

**Files:** `src/components/hub/modules/ListingsModule.tsx`, `src/components/hub/__tests__/ListingsModule.test.tsx`

- [ ] **Step 1: Failing tests** — in the existing test file (its options mock reads `state.options`), add:

```tsx
  it('offers to email a link to the listed address', () => {
    state.options = { domain_match: false, domain_instant: false, listed_email_masked: 'i***@bar.example', code_available: true };
    renderModule('/hub/listings?type=venues&id=22222222-2222-2222-2222-222222222222&name=Bar');
    fireEvent.click(screen.getByRole('button', { name: 'Email a link to i***@bar.example' }));
    expect(state.mutate).toHaveBeenCalledWith({
      kind: 'requestCode',
      type: 'venues',
      id: '22222222-2222-2222-2222-222222222222',
    });
  });

  it('hides the email-link block when the listing has no email', () => {
    state.options = { domain_match: false, domain_instant: false, listed_email_masked: null, code_available: false };
    renderModule('/hub/listings?type=venues&id=22222222-2222-2222-2222-222222222222&name=Bar');
    expect(screen.queryByRole('button', { name: /Email a link/ })).toBeNull();
  });
```

Adapt `renderModule`, `state.options` and `state.mutate` to the names the file actually uses (read its top first); keep the assertions. Update the file's default `state.options` in `beforeEach` to include `listed_email_masked: null, code_available: false`.

- [ ] **Step 2: Run to see them fail**

Run: `npx vitest run src/components/hub/__tests__/ListingsModule.test.tsx` — Expected: the first new test fails (no button).

- [ ] **Step 3: Implement** — in `ClaimForm`, after the domain-match block, add (a separate mutation instance so its success message does not mix with the evidence form):

```tsx
      {options.data?.code_available && options.data.listed_email_masked && (
        <div className="grid gap-2 rounded-element bg-muted p-4">
          <p>
            {t(
              'ownership.codeHelp',
              "Prove you run this listing: we send a one-time link to the email address on the listing. Open it within 24 hours with this account.",
            )}
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => codeAction.mutate({ kind: 'requestCode', type, id })}
            disabled={codeAction.isPending || codeAction.isSuccess}
          >
            {t('ownership.codeSend', 'Email a link to {{email}}', {
              email: options.data.listed_email_masked,
            })}
          </Button>
          {codeAction.isSuccess && (
            <p role="status">
              {t('ownership.codeSent', 'Link sent to {{email}}. It works for 24 hours.', {
                email: options.data.listed_email_masked,
              })}
            </p>
          )}
          {codeAction.error && (
            <p role="alert" className="text-destructive">
              {codeAction.error.message}
            </p>
          )}
        </div>
      )}
```

with `const codeAction = useListingOwnershipAction();` next to the existing `action`. If the test's `react-i18next` mock ignores interpolation options, make the mock interpolate `{{email}}` (`fallback.replace('{{email}}', opts.email)`) rather than changing the component.

- [ ] **Step 4: Run tests** — Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/components/hub/modules/ListingsModule.tsx src/components/hub/__tests__/ListingsModule.test.tsx
git commit -m "Listing claims: email-a-link block in the claim form"
```

---

### Task 7: `/claim/:token` page

**Files:** create `src/pages/ClaimInvitation.tsx`, `src/pages/__tests__/ClaimInvitation.test.tsx`; modify `src/routes.tsx`; regenerate `functions/_lib/appRoutes.json`.

- [ ] **Step 1: Failing test** — create `src/pages/__tests__/ClaimInvitation.test.tsx`:

```tsx
/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';

const state = vi.hoisted(() => ({
  user: null as null | { id: string },
  invitation: { status: 'sent' } as Record<string, unknown>,
  mutate: vi.fn(),
  navigate: vi.fn(),
  result: undefined as undefined | { status: string },
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: unknown, opts?: Record<string, string>) => {
      const text = typeof fallback === 'string' ? fallback : key;
      return opts ? text.replace(/\{\{(\w+)\}\}/g, (_, k: string) => opts[k] ?? '') : text;
    },
  }),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: state.user, loading: false }) }));
vi.mock('@/hooks/useLocalizedNavigate', () => ({ useLocalizedNavigate: () => state.navigate }));
vi.mock('@/hooks/useListingClaimInvitation', () => ({
  useListingClaimInvitation: () => ({ data: state.invitation, isLoading: false, error: null, refetch: vi.fn() }),
  useListingClaimInvitationAction: () => ({
    mutate: state.mutate,
    isPending: false,
    data: state.result,
    error: null,
  }),
}));

import ClaimInvitation from '../ClaimInvitation';

const TOKEN = 'a'.repeat(64);
function renderPage() {
  return render(
    <MemoryRouter initialEntries={[`/claim/${TOKEN}`]}>
      <Routes>
        <Route path="/claim/:token" element={<ClaimInvitation />} />
      </Routes>
    </MemoryRouter>,
  );
}

const sent = {
  status: 'sent',
  origin: 'self_service',
  entity_type: 'venues',
  listing_name: 'Bar Example',
  listing_slug: 'bar-example',
  masked_email: 'i***@bar.example',
  requires_requester: true,
};

describe('ClaimInvitation', () => {
  beforeEach(() => {
    state.user = null;
    state.invitation = sent;
    state.mutate.mockReset();
    state.navigate.mockReset();
    state.result = undefined;
  });

  it('asks a signed-out visitor to sign in and come back', () => {
    renderPage();
    expect(screen.getByRole('heading', { name: 'Bar Example' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in to manage this listing' }));
    expect(state.navigate).toHaveBeenCalledWith(`/auth?redirect=${encodeURIComponent(`/claim/${TOKEN}`)}`);
  });

  it('accepts for a signed-in user', () => {
    state.user = { id: 'u1' };
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Manage this listing' }));
    expect(state.mutate).toHaveBeenCalledWith('accept');
  });

  it('lets anyone decline without signing in', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: "This wasn't me" }));
    expect(state.mutate).toHaveBeenCalledWith('decline');
  });

  it('explains an expired link', () => {
    state.invitation = { ...sent, status: 'expired' };
    renderPage();
    expect(screen.getByText('This link has expired.')).toBeTruthy();
  });

  it('explains an unknown link', () => {
    state.invitation = { status: 'invalid' };
    renderPage();
    expect(screen.getByText('This link is not valid.')).toBeTruthy();
  });

  it('reports a pending claim after accepting', () => {
    state.user = { id: 'u1' };
    state.result = { status: 'pending' };
    renderPage();
    expect(screen.getByText(/An admin will review it/)).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run to see it fail**

Run: `npx vitest run src/pages/__tests__/ClaimInvitation.test.tsx` — Expected: FAIL (module not found).

- [ ] **Step 3: Implement `src/pages/ClaimInvitation.tsx`**

```tsx
import { useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/ui/EmptyState';
import { PageContainer } from '@/components/layout/PageContainer';
import { useAuth } from '@/hooks/useAuth';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import {
  useListingClaimInvitation,
  useListingClaimInvitationAction,
} from '@/hooks/useListingClaimInvitation';

export default function ClaimInvitation() {
  const { t } = useTranslation();
  const { token } = useParams<{ token: string }>();
  const { user } = useAuth();
  const navigate = useLocalizedNavigate();
  const { data: invitation, isLoading, error, refetch } = useListingClaimInvitation(token);
  const action = useListingClaimInvitationAction(token);
  const outcome = action.data?.status;

  let body: React.ReactNode;
  if (isLoading) {
    body = <Skeleton className="h-40 w-full rounded-container" />;
  } else if (error) {
    body = <ErrorState onRetry={() => void refetch()} />;
  } else if (outcome === 'verified') {
    body = (
      <>
        <p>{t('claimInvitation.verified', 'You now manage this listing.')}</p>
        <Button className="self-start" onClick={() => navigate('/hub/listings')}>
          {t('claimInvitation.openListings', 'Open my listings')}
        </Button>
      </>
    );
  } else if (outcome === 'pending') {
    body = (
      <>
        <p>
          {t(
            'claimInvitation.pending',
            'Your claim is in. An admin will review it and email you the result.',
          )}
        </p>
        <Button className="self-start" onClick={() => navigate('/hub/listings')}>
          {t('claimInvitation.openListings', 'Open my listings')}
        </Button>
      </>
    );
  } else if (outcome === 'declined' || invitation?.status === 'declined') {
    body = <p>{t('claimInvitation.declined', 'Thanks. We will not send links to this address again.')}</p>;
  } else if (invitation?.status === 'expired') {
    body = <p>{t('claimInvitation.expired', 'This link has expired.')}</p>;
  } else if (invitation?.status === 'claimed') {
    body = <p>{t('claimInvitation.used', 'This link was already used.')}</p>;
  } else if (invitation?.status !== 'sent') {
    body = <p>{t('claimInvitation.invalid', 'This link is not valid.')}</p>;
  } else {
    body = (
      <>
        <p>
          {t(
            'claimInvitation.intro',
            'This link was sent to {{email}}, the address on this listing. Manage the listing to update its details on queer.guide.',
            { email: invitation.masked_email ?? '' },
          )}
        </p>
        {invitation.requires_requester && (
          <p className="text-13 text-muted-foreground">
            {t(
              'claimInvitation.sameAccount',
              'Use the queer.guide account that asked for this link.',
            )}
          </p>
        )}
        {action.error && (
          <p role="alert" className="text-destructive">
            {action.error.message}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {user ? (
            <Button onClick={() => action.mutate('accept')} disabled={action.isPending}>
              {t('claimInvitation.accept', 'Manage this listing')}
            </Button>
          ) : (
            <Button onClick={() => navigate(`/auth?redirect=${encodeURIComponent(`/claim/${token}`)}`)}>
              {t('claimInvitation.signIn', 'Sign in to manage this listing')}
            </Button>
          )}
          <Button variant="outline" onClick={() => action.mutate('decline')} disabled={action.isPending}>
            {t('claimInvitation.decline', "This wasn't me")}
          </Button>
        </div>
      </>
    );
  }

  return (
    <PageContainer size="form">
      <Card>
        <CardContent className="flex flex-col gap-4 p-6">
          <h1 className="font-display text-headline leading-tight">
            {invitation?.listing_name ?? t('claimInvitation.title', 'Manage a listing')}
          </h1>
          {body}
        </CardContent>
      </Card>
    </PageContainer>
  );
}
```

If `React.ReactNode` is not in scope under the project's JSX settings, add `import type { ReactNode } from 'react';` and use `ReactNode`. If `PageContainer` has no `size="form"`, read `src/components/layout/PageContainer.tsx` and use its form-width prop.

- [ ] **Step 4: Route** — in `src/routes.tsx`, add next to `const GroupInviteAccept = lazyRetry(...)`:

```tsx
const ClaimInvitation = lazyRetry(() => import('./pages/ClaimInvitation'));
```

and next to `<Route path="meet/groups/invite/:token" ... />`:

```tsx
          <Route path="claim/:token" element={<ClaimInvitation />} />
```

Then regenerate the edge route manifest: `node scripts/agent-route-manifest.mjs` and confirm `grep -c '"/claim/' functions/_lib/appRoutes.json` is ≥ 1 (read the file to match its key format).

- [ ] **Step 5: Run tests** — `npx vitest run src/pages/__tests__/ClaimInvitation.test.tsx` → 6 passed; `npx vitest run functions/_lib` → pass.

- [ ] **Step 6: Commit**

```bash
git add src/pages/ClaimInvitation.tsx src/pages/__tests__/ClaimInvitation.test.tsx src/routes.tsx functions/_lib/appRoutes.json
git commit -m "Listing claims: /claim/:token page"
```

---

### Task 8: Locale keys

- [ ] Add to `en.json` / `de.json` under `ownership`: `codeHelp`, `codeSend`, `codeSent`; and a new top-level `claimInvitation` object with `title`, `intro`, `sameAccount`, `accept`, `signIn`, `decline`, `verified`, `pending`, `openListings`, `declined`, `expired`, `used`, `invalid`, `wrongAccount`, `signOut` — English text exactly as the `t()` defaults above. German:

```json
"codeHelp": "Zeig, dass du diesen Eintrag betreibst: Wir senden einen Einmal-Link an die E-Mail-Adresse im Eintrag. Öffne ihn innerhalb von 24 Stunden mit diesem Konto.",
"codeSend": "Link an {{email}} senden",
"codeSent": "Link an {{email}} gesendet. Er gilt 24 Stunden."
```

```json
"claimInvitation": {
  "title": "Eintrag verwalten",
  "intro": "Dieser Link ging an {{email}}, die Adresse in diesem Eintrag. Verwalte den Eintrag, um seine Angaben auf queer.guide zu aktualisieren.",
  "sameAccount": "Nutze das queer.guide-Konto, das den Link angefordert hat.",
  "accept": "Diesen Eintrag verwalten",
  "signIn": "Anmelden und Eintrag verwalten",
  "decline": "Das war ich nicht",
  "verified": "Du verwaltest diesen Eintrag jetzt.",
  "pending": "Deine Anfrage ist eingegangen. Ein Admin prüft sie und schickt dir das Ergebnis per E-Mail.",
  "wrongAccount": "Du bist mit einem anderen Konto angemeldet als dem, das den Link angefordert hat. Melde dich ab und mit diesem Konto wieder an.",
  "signOut": "Abmelden",
  "openListings": "Meine Einträge öffnen",
  "declined": "Danke. Wir senden keine Links mehr an diese Adresse.",
  "expired": "Dieser Link ist abgelaufen.",
  "used": "Dieser Link wurde schon verwendet.",
  "invalid": "Dieser Link ist ungültig."
}
```

- [ ] Fill the other 9 src locales with real translations (as in PR 1; `i18n:fill` writes placeholders that `i18n:check` rejects), then `npm run i18n:sync && npm run i18n:check` → exit 0.
- [ ] Commit both trees; verify with `git show HEAD --stat`.

---

### Task 9: Verify, PR, prod check

- [ ] `python3 supabase/tests/isolated/run_listing_owner_management.py` → PASS; `npx vitest run src/components/hub src/hooks src/pages/__tests__/ClaimInvitation.test.tsx functions/_lib` → pass; `npm run typecheck` → no new errors; `npx eslint` on touched files → clean.
- [ ] `git fetch origin && git merge origin/main`; confirm our migration version sorts above every version on `origin/main`; otherwise `node scripts/next-migration-version.mjs --renumber <migration>` and grep for the old version.
- [ ] Push, `gh pr create` (body lists the spec deviations at the top of this plan), bind the PR.
- [ ] After merge, check on prod by NAME: `select name from supabase_migrations.schema_migrations where version = '<version>'` returns `listing_claim_invitations`; `select public.listing_claim_mask_email('info@barxy.ch')` returns `i***@barxy.ch`; open `https://queer.guide/claim/` + 64 zeros and see "This link is not valid".
