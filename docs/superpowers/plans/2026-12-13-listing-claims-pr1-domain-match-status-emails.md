# Listing claims PR 1: domain-match verification, status emails, review link fix

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A claimant whose confirmed account email uses the listing's own website domain becomes the verified owner instantly; every claimant gets an email when their claim is received, verified, declined or revoked; the admin "View listing" link works.

**Architecture:** One new migration adds two pure SQL helpers (website host, domain match), one claimant RPC (`claim_listing_by_email_domain`), one read RPC (`listing_ownership_options`) and an AFTER trigger on `listing_owner_claims` that queues status emails through `public.email_enqueue` (the pattern of `api_private.notify_mfa_recovery_used`). The frontend adds a "Verify with my email domain" button to the existing claim form and resolves slugs for the admin review links. PRs 2–5 of the spec (`docs/superpowers/specs/2026-12-13-listing-claim-invitations-design.md`) reuse `listing_claim_domain_matches` as the trust rule.

**Tech Stack:** PostgreSQL 17 (Supabase), React 19 + TanStack Query, vitest, the isolated Postgres harness `supabase/tests/isolated/run_listing_owner_management.py`.

**Spec deviation:** the spec lists Deno tests for the trust computation. The rule lives in SQL only (`listing_claim_domain_matches`), so there is one implementation; it is tested in the SQL harness.

---

## File map

| File | Change |
|---|---|
| `supabase/migrations/<version>_listing_owner_domain_claims.sql` | Create: helpers, RPCs, status-email trigger |
| `supabase/tests/listing_owner_domain_claims.sql` | Create: SQL checks for the new migration |
| `supabase/tests/isolated/run_listing_owner_management.py` | Modify: stub email + profiles, apply the new migration and checks |
| `src/hooks/useListingOwnership.ts` | Modify: slugs for review rows, `useListingOwnershipOptions`, `domainClaim` action |
| `src/lib/listingOwnership.ts` | Modify: `listing_slug` on the claim type, `DOMAIN_CLAIM_TYPES` |
| `src/components/hub/modules/ListingsModule.tsx` | Modify: review link uses slug, domain-claim button |
| `src/components/hub/modules/__tests__/ListingsModule.test.tsx` | Create |
| `src/i18n/locales/*.json`, `public/locales/*.json` | Modify: new `ownership.*` keys |

---

### Task 0: Worktree setup

- [ ] **Step 1: Install dependencies** (the worktree has no `node_modules`; the pre-commit hook needs them)

Run: `npm install`
Expected: exits 0.

- [ ] **Step 2: Confirm the harness runs green before any change**

Run: `python3 supabase/tests/isolated/run_listing_owner_management.py`
Expected: last line `PASS: verified listing ownership permissions and lifecycle across all supported types`

---

### Task 1: Allocate the migration and wire it into the harness

**Files:**
- Create: `supabase/migrations/<version>_listing_owner_domain_claims.sql`
- Create: `supabase/tests/listing_owner_domain_claims.sql`
- Modify: `supabase/tests/isolated/run_listing_owner_management.py`

- [ ] **Step 1: Allocate the version**

Run: `node scripts/next-migration-version.mjs --create listing_owner_domain_claims`
Expected: prints the created path, e.g. `supabase/migrations/9999179xxxxxxx_listing_owner_domain_claims.sql`. Use that exact path everywhere below as `<migration>`.

- [ ] **Step 2: Put a header in the migration**

Replace the file contents with:

```sql
-- Listing claims: verify by email domain, and tell claimants what happened.
--
-- 1. listing_claim_domain_matches(email, website): the account email's domain
--    is the listing website's host or a parent/child of it, and is not a
--    freemail provider. One implementation; the invitation PRs reuse it.
-- 2. claim_listing_by_email_domain(type, id): a confirmed account whose email
--    passes (1) becomes the verified owner of an organization, venue or hotel
--    with no admin step. Events and products are excluded: their website is
--    often a ticketing or shop platform, not the owner's own domain.
-- 3. listing_ownership_options(type, id): tells the claim form whether (2)
--    is available to the signed-in user.
-- 4. A trigger on listing_owner_claims queues a transactional email to the
--    claimant on pending / verified / rejected / revoked. A failure to queue
--    never blocks the claim.
```

- [ ] **Step 3: Extend the harness schema with the stubs the new migration needs**

In `supabase/tests/isolated/run_listing_owner_management.py`, append to the `SCHEMA` string, just before its closing `"""`:

```sql
create schema api_private;
create table public.profiles(user_id uuid primary key, privacy_settings jsonb default '{}', is_test_account boolean default false);
create table public.test_email_log(key text, recipient text, payload jsonb, template text, user_id uuid);
create function public.email_enqueue(p_key text,p_recipient text,p_payload jsonb,p_template text default null,p_expires timestamptz default null,p_user uuid default null)
returns void language sql as $$ insert into public.test_email_log values(p_key,p_recipient,p_payload,p_template,p_user) $$;
update public.organizations set website='https://www.test-org.example' where slug='test-org';
update public.venues set website='https://test-venue.example/home' where slug='test-venue';
update public.hotels set website='http://test-hotel.example' where slug='test-hotel';
```

- [ ] **Step 4: Apply the new migration and checks after the existing ones**

In the same file, replace:

```python
        migration = next((ROOT / 'supabase/migrations').glob('*_verified_listing_owners.sql')).read_text()
        checks = (ROOT / 'supabase/tests/listing_owner_management.sql').read_text()
```

with:

```python
        migrations_dir = ROOT / 'supabase/migrations'
        migration = next(migrations_dir.glob('*_verified_listing_owners.sql')).read_text()
        migration += next(migrations_dir.glob('*_listing_owner_domain_claims.sql')).read_text()
        checks = (ROOT / 'supabase/tests/listing_owner_management.sql').read_text()
        checks += (ROOT / 'supabase/tests/listing_owner_domain_claims.sql').read_text()
```

- [ ] **Step 5: Create an empty check file and run the harness**

Create `supabase/tests/listing_owner_domain_claims.sql` containing only:

```sql
-- Checks for the listing_owner_domain_claims migration. Run by supabase/tests/isolated/run_listing_owner_management.py.
```

Run: `python3 supabase/tests/isolated/run_listing_owner_management.py`
Expected: PASS (the migration has only comments so far).

- [ ] **Step 6: Commit**

```bash
git add supabase/migrations/*_listing_owner_domain_claims.sql supabase/tests/listing_owner_domain_claims.sql supabase/tests/isolated/run_listing_owner_management.py
git commit -m "Listing claims: scaffold domain-claim migration and harness"
```

---

### Task 2: Domain-match helpers

**Files:**
- Modify: `<migration>`
- Modify: `supabase/tests/listing_owner_domain_claims.sql`

- [ ] **Step 1: Write the failing checks**

Append to `supabase/tests/listing_owner_domain_claims.sql`:

```sql
do $$
declare r record;
begin
  for r in select * from (values
    ('info@barxy.ch',         'https://www.barxy.ch/',          true,  'same domain, www stripped'),
    ('INFO@BarXY.ch',         'barxy.ch',                       true,  'case and missing scheme'),
    ('info@barxy.ch',         'https://shop.barxy.ch/de?a=1',   true,  'website on a subdomain'),
    ('team@mail.barxy.ch',    'https://barxy.ch',               true,  'email on a subdomain'),
    ('info@barxy.ch',         'https://barxy.com',              false, 'different TLD'),
    ('info@notbarxy.ch',      'https://barxy.ch',               false, 'suffix without a dot'),
    ('someone@gmail.com',     'https://gmail.com',              false, 'freemail never matches'),
    ('info@barxy.ch',         null,                             false, 'no website'),
    ('info@barxy.ch',         '',                               false, 'blank website'),
    ('not-an-email',          'https://barxy.ch',               false, 'no @'),
    ('info@barxy.ch',         'https://user@barxy.ch:8080/x',   true,  'userinfo and port stripped')
  ) as t(email, website, expected, label) loop
    if public.listing_claim_domain_matches(r.email, r.website) is distinct from r.expected then
      raise exception 'listing_claim_domain_matches(%, %) should be % (%)', r.email, r.website, r.expected, r.label;
    end if;
  end loop;
  if public.listing_claim_website_host('https://WWW.Example.org/path') <> 'example.org' then
    raise exception 'listing_claim_website_host did not normalise';
  end if;
end;
$$;
```

- [ ] **Step 2: Run to see it fail**

Run: `python3 supabase/tests/isolated/run_listing_owner_management.py`
Expected: FAIL with `function public.listing_claim_domain_matches(unknown, unknown) does not exist`.

- [ ] **Step 3: Implement the helpers**

Append to `<migration>`:

```sql
create function public.listing_claim_website_host(p_website text)
returns text language sql immutable set search_path = '' as $$
  select nullif(
    regexp_replace(
      regexp_replace(
        regexp_replace(
          regexp_replace(lower(btrim(coalesce(p_website, ''))), '^[a-z][a-z0-9+.-]*://', ''),
        '^[^/@]*@', ''),
      '[/?#:].*$', ''),
    '^www\.', ''),
  '');
$$;

create function public.listing_claim_domain_matches(p_email text, p_website text)
returns boolean language sql immutable set search_path = '' as $$
  with x as (
    select lower(btrim(split_part(coalesce(p_email, ''), '@', 2))) as ed,
           public.listing_claim_website_host(p_website) as wd,
           position('@' in coalesce(p_email, '')) > 0 as has_at
  )
  select coalesce(
    has_at and ed like '%.%' and wd like '%.%'
    and ed <> all (array[
      'gmail.com','googlemail.com','hotmail.com','hotmail.de','hotmail.fr','outlook.com','outlook.de',
      'live.com','msn.com','yahoo.com','yahoo.de','yahoo.fr','icloud.com','me.com','mac.com','aol.com',
      'gmx.de','gmx.net','gmx.ch','gmx.at','web.de','t-online.de','freenet.de','proton.me','protonmail.com',
      'bluewin.ch','hispeed.ch','sunrise.ch','orange.fr','free.fr','laposte.net','libero.it','virgilio.it',
      'mail.ru','yandex.ru','qq.com','163.com','naver.com'])
    and (ed = wd or right(wd, length(ed) + 1) = '.' || ed or right(ed, length(wd) + 1) = '.' || wd),
    false)
  from x;
$$;

revoke all on function public.listing_claim_website_host(text), public.listing_claim_domain_matches(text, text)
  from public, anon, authenticated;
```

- [ ] **Step 4: Run to see it pass**

Run: `python3 supabase/tests/isolated/run_listing_owner_management.py`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/*_listing_owner_domain_claims.sql supabase/tests/listing_owner_domain_claims.sql
git commit -m "Listing claims: email-domain match helpers"
```

---

### Task 3: Domain claim and options RPCs

**Files:**
- Modify: `<migration>`
- Modify: `supabase/tests/listing_owner_domain_claims.sql`

Harness facts used below: user `…0001` has email `00000000-0000-0000-0000-000000000001@example.org` (domain `example.org`), so for a domain match the test sets that user's email to `owner@test-venue.example`.

- [ ] **Step 1: Write the failing checks**

Append to `supabase/tests/listing_owner_domain_claims.sql`:

```sql
begin;
update auth.users set email='owner@test-venue.example' where id='00000000-0000-0000-0000-000000000001';
update auth.users set email='someone@gmail.com' where id='00000000-0000-0000-0000-000000000002';
set local role authenticated;

-- Options: true only for a matching confirmed account on a supported type.
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$begin
  if (public.listing_ownership_options('venues','10000000-0000-0000-0000-000000000001')->>'domain_match')::boolean is not true then
    raise exception 'options should offer domain match on the matching venue'; end if;
  if (public.listing_ownership_options('hotels','10000000-0000-0000-0000-000000000001')->>'domain_match')::boolean then
    raise exception 'options offered domain match on a non-matching hotel'; end if;
  if (public.listing_ownership_options('events','10000000-0000-0000-0000-000000000001')->>'domain_match')::boolean then
    raise exception 'options offered domain match on an event'; end if;
  if (public.listing_ownership_options('venues','99999999-0000-0000-0000-000000000001')->>'domain_match')::boolean then
    raise exception 'options offered domain match on a missing listing'; end if;
end$$;

-- Non-matching account is refused.
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$begin
  begin
    perform public.claim_listing_by_email_domain('venues','10000000-0000-0000-0000-000000000001');
    raise exception 'freemail account verified by domain';
  exception when insufficient_privilege then null; end;
end$$;

-- Matching account becomes the verified owner and can edit.
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare v_claim uuid; v_status text;begin
  v_claim := public.claim_listing_by_email_domain('venues','10000000-0000-0000-0000-000000000001');
  select status into v_status from public.listing_owner_claims where id=v_claim;
  if v_status <> 'verified' then raise exception 'domain claim status is %', v_status; end if;
  perform public.get_owned_listing(v_claim);
  if not exists(select 1 from public.listing_owner_audit where claim_id=v_claim and action='verified_by_domain') then
    raise exception 'domain claim not audited'; end if;
end$$;

-- A second matching account cannot take an owned listing.
reset role;
update auth.users set email='other@test-venue.example' where id='00000000-0000-0000-0000-000000000002';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$begin
  begin
    perform public.claim_listing_by_email_domain('venues','10000000-0000-0000-0000-000000000001');
    raise exception 'second owner verified by domain';
  exception when others then
    if sqlerrm not like '%already has a verified owner%' then raise; end if;
  end;
end$$;

-- Events are not eligible even with a matching domain.
reset role;
update public.events set website='https://test-venue.example' where slug='test-event';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$begin
  begin
    perform public.claim_listing_by_email_domain('events','10000000-0000-0000-0000-000000000001');
    raise exception 'event verified by domain';
  exception when invalid_parameter_value then null; end;
end$$;
rollback;

do $$begin
  if has_function_privilege('anon','public.claim_listing_by_email_domain(text,uuid)','execute')
    or has_function_privilege('anon','public.listing_ownership_options(text,uuid)','execute')
    or has_function_privilege('authenticated','public.listing_claim_domain_matches(text,text)','execute') then
    raise exception 'domain-claim privileges leaked';
  end if;
end$$;
```

- [ ] **Step 2: Run to see it fail**

Run: `python3 supabase/tests/isolated/run_listing_owner_management.py`
Expected: FAIL with `function public.listing_ownership_options(unknown, uuid) does not exist`.

- [ ] **Step 3: Implement the RPCs**

Append to `<migration>`:

```sql
create function public.listing_ownership_options(p_type text, p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_email text; v_listing jsonb;
begin
  if p_type not in ('organizations','venues','hotels') then return jsonb_build_object('domain_match', false); end if;
  select email into v_email from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if v_email is null then return jsonb_build_object('domain_match', false); end if;
  v_listing := public.listing_owner_snapshot(p_type, p_id);
  return jsonb_build_object('domain_match',
    public.listing_claim_domain_matches(v_email, v_listing->'values'->>'website'));
exception when no_data_found then
  return jsonb_build_object('domain_match', false);
end;
$$;

create function public.claim_listing_by_email_domain(p_type text, p_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_email text; v_listing jsonb; v_host text; v_id uuid;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if p_type not in ('organizations','venues','hotels') then
    raise exception 'Email-domain verification is not available for this listing type' using errcode = '22023';
  end if;
  select email into v_email from auth.users where id = v_uid and email_confirmed_at is not null;
  if v_email is null then
    raise exception 'Verify your account email before requesting ownership' using errcode = '42501';
  end if;
  v_listing := public.listing_owner_snapshot(p_type, p_id);
  if not public.listing_claim_domain_matches(v_email, v_listing->'values'->>'website') then
    raise exception 'Your account email does not use this listing''s website domain' using errcode = '42501';
  end if;
  v_host := public.listing_claim_website_host(v_listing->'values'->>'website');
  perform pg_advisory_xact_lock(hashtextextended(p_type || ':' || p_id::text, 0));
  if exists (select 1 from public.listing_owner_claims where entity_type = p_type and entity_id = p_id and status = 'verified') then
    raise exception 'Listing already has a verified owner';
  end if;
  insert into public.listing_owner_claims(entity_type, entity_id, user_id, contact_email, listing_name,
      evidence_url, evidence_notes, status, review_notes, reviewed_at)
  values (p_type, p_id, v_uid, v_email, v_listing->>'name', 'https://' || v_host,
      format('Automatic: account email domain %s matches the listing website %s.', split_part(v_email, '@', 2), v_host),
      'verified', 'Verified automatically: account email domain matches the listing website.', now())
  on conflict (entity_type, entity_id, user_id) do update
    set status = 'verified', evidence_url = excluded.evidence_url, evidence_notes = excluded.evidence_notes,
        contact_email = excluded.contact_email, review_notes = excluded.review_notes,
        reviewed_by = null, reviewed_at = now(), updated_at = now()
    where listing_owner_claims.status in ('pending', 'withdrawn')
  returning id into v_id;
  if v_id is null then raise exception 'This claim was declined or revoked; contact support'; end if;
  insert into public.listing_owner_audit(claim_id, actor_id, action, changes)
    values (v_id, v_uid, 'verified_by_domain', jsonb_build_object('email_domain', split_part(v_email, '@', 2), 'website_host', v_host));
  return v_id;
end;
$$;

revoke all on function public.listing_ownership_options(text, uuid), public.claim_listing_by_email_domain(text, uuid)
  from public, anon;
grant execute on function public.listing_ownership_options(text, uuid), public.claim_listing_by_email_domain(text, uuid)
  to authenticated;
```

- [ ] **Step 4: Run to see it pass**

Run: `python3 supabase/tests/isolated/run_listing_owner_management.py`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/*_listing_owner_domain_claims.sql supabase/tests/listing_owner_domain_claims.sql
git commit -m "Listing claims: verify ownership by email domain"
```

---

### Task 4: Claimant status emails

**Files:**
- Modify: `<migration>`
- Modify: `supabase/tests/listing_owner_domain_claims.sql`

- [ ] **Step 1: Write the failing checks**

Append to `supabase/tests/listing_owner_domain_claims.sql`:

```sql
begin;
delete from public.test_email_log;
insert into public.profiles(user_id) values ('00000000-0000-0000-0000-000000000001') on conflict do nothing;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare v_claim uuid;begin
  v_claim := public.request_listing_ownership('organizations','10000000-0000-0000-0000-000000000001',
    'https://example.org/team','Status email check, rolled back.');
  perform set_config('test.status_claim', v_claim::text, true);
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
select public.review_listing_ownership(current_setting('test.status_claim')::uuid,'rejected','Evidence <b>does not</b> name the claimant.');
reset role;
do $$declare v_rows int; v_html text;begin
  select count(*) into v_rows from public.test_email_log where template='listing_claim_status';
  if v_rows <> 2 then raise exception 'expected 2 status emails (pending, rejected), got %', v_rows; end if;
  select payload->>'html' into v_html from public.test_email_log where key like '%:rejected:%';
  if v_html is null or v_html not like '%&lt;b&gt;does not&lt;/b&gt;%' then
    raise exception 'review notes not HTML-escaped: %', v_html; end if;
  if exists(select 1 from public.test_email_log where user_id is distinct from '00000000-0000-0000-0000-000000000001') then
    raise exception 'status email addressed to someone other than the claimant'; end if;
end$$;

-- Test accounts get nothing.
delete from public.test_email_log;
update public.profiles set is_test_account = true where user_id='00000000-0000-0000-0000-000000000001';
update public.listing_owner_claims set status='pending' where id=current_setting('test.status_claim')::uuid;
do $$begin
  if exists(select 1 from public.test_email_log) then raise exception 'test account received a status email'; end if;
end$$;
rollback;
```

- [ ] **Step 2: Run to see it fail**

Run: `python3 supabase/tests/isolated/run_listing_owner_management.py`
Expected: FAIL with `expected 2 status emails (pending, rejected), got 0`.

- [ ] **Step 3: Implement the trigger**

Append to `<migration>`:

```sql
create function api_private.notify_listing_claim_status()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_email text; v_ps jsonb; v_test boolean;
  v_link constant text := 'https://queer.guide/hub/listings';
  v_name text := replace(replace(replace(replace(new.listing_name, '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;');
  v_notes text := replace(replace(replace(replace(coalesce(new.review_notes, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;');
  v_from text := 'The Queer Guide <noreply@queer.guide>';
  v_subject text; v_lead text; v_text text;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then return new; end if;
  if new.status not in ('pending', 'verified', 'rejected', 'revoked') then return new; end if;
  select lower(btrim(u.email)) into v_email from auth.users u where u.id = new.user_id and u.email_confirmed_at is not null;
  if v_email is null then return new; end if;
  select p.privacy_settings, coalesce(p.is_test_account, false) into v_ps, v_test from public.profiles p where p.user_id = new.user_id;
  if coalesce(v_test, false) then return new; end if;

  if coalesce(v_ps->>'discreet_notifications', 'false') = 'true' then
    v_from := 'Notifications <noreply@kampa.app>';
    v_subject := 'You have a new notification';
    v_lead := 'You have a new notification. Sign in to see it.';
    v_text := v_lead || ' ' || v_link;
    v_notes := '';
  else
    case new.status
      when 'pending' then
        v_subject := 'We received your claim for ' || new.listing_name;
        v_lead := 'We received your claim for <strong>' || v_name || '</strong>. We will email you when it is decided.';
      when 'verified' then
        v_subject := 'You now manage ' || new.listing_name || ' on queer.guide';
        v_lead := 'Your claim for <strong>' || v_name || '</strong> is verified. You can edit the listing now.';
      when 'rejected' then
        v_subject := 'Your claim for ' || new.listing_name || ' was not approved';
        v_lead := 'Your claim for <strong>' || v_name || '</strong> was not approved.';
      else
        v_subject := 'Your access to ' || new.listing_name || ' was removed';
        v_lead := 'Your access to manage <strong>' || v_name || '</strong> was removed.';
    end case;
    v_text := regexp_replace(v_lead, '<[^>]+>', '', 'g')
      || case when new.status in ('rejected', 'revoked') and new.review_notes is not null then ' Reason: ' || new.review_notes else '' end
      || ' ' || v_link;
  end if;

  perform public.email_enqueue(
    'listing-claim:' || new.id::text || ':' || new.status || ':' || floor(extract(epoch from new.updated_at))::bigint::text,
    v_email,
    jsonb_build_object('category', 'transactional', 'from', v_from, 'to', v_email, 'subject', v_subject,
      'html', '<p>' || v_lead || '</p>'
        || case when new.status in ('rejected', 'revoked') and v_notes <> '' then '<p>Reason: ' || v_notes || '</p>' else '' end
        || '<p><a href="' || v_link || '">Your listings</a></p>',
      'text', v_text, 'headers', '{}'::jsonb),
    'listing_claim_status',
    now() + interval '7 days',
    new.user_id);
  return new;
exception when others then
  -- The claim decision stands either way; the audit row is the record.
  return new;
end;
$$;
revoke all on function api_private.notify_listing_claim_status() from public, anon, authenticated;

create trigger listing_owner_claims_notify
  after insert or update of status on public.listing_owner_claims
  for each row execute function api_private.notify_listing_claim_status();
```

- [ ] **Step 4: Run to see it pass**

Run: `python3 supabase/tests/isolated/run_listing_owner_management.py`
Expected: PASS. If the test-account block fails because `updated_at` did not change, the key still differs by status (`pending` vs `rejected`), so the failure is real — check the `is_test_account` branch.

- [ ] **Step 5: Dry-run the whole migration on prod, rolled back**

Run the full contents of `<migration>` followed by `select 1/0;` through the Supabase MCP `execute_sql` against project `xqeacpakadqfxjxjcewc` (one call = one transaction; the forced error rolls it back).
Expected: error `division by zero` and nothing else. Any other error is a real incompatibility with prod (for example a missing `api_private` grant) and must be fixed before continuing.

- [ ] **Step 6: Commit**

```bash
git add supabase/migrations/*_listing_owner_domain_claims.sql supabase/tests/listing_owner_domain_claims.sql
git commit -m "Listing claims: email claimants on every status change"
```

---

### Task 5: Hook changes (slugs for review, options, domain claim)

**Files:**
- Modify: `src/lib/listingOwnership.ts`
- Modify: `src/hooks/useListingOwnership.ts`

- [ ] **Step 1: Extend the types**

In `src/lib/listingOwnership.ts`, add `listing_slug` to `ListingOwnerClaim` and the domain-claim type list:

```ts
export interface ListingOwnerClaim {
  id: string;
  entity_type: OwnerListingType;
  entity_id: string;
  user_id: string;
  contact_email: string;
  listing_name: string;
  evidence_url: string;
  evidence_notes: string;
  status: ListingClaimStatus;
  review_notes: string | null;
  created_at: string;
  /** Resolved client-side for the admin review list; null when the listing is gone. */
  listing_slug?: string | null;
}

/** Types where a matching account email domain verifies ownership without review. */
export const DOMAIN_CLAIM_TYPES: readonly OwnerListingType[] = ['organizations', 'venues', 'hotels'];
```

- [ ] **Step 2: Resolve slugs in review mode**

In `src/hooks/useListingOwnership.ts`, replace the `queryFn` of `useListingOwnership` with:

```ts
    queryFn: async () => {
      let query = untypedFrom('listing_owner_claims').select('*');
      query = review ? query.in('status', ['pending', 'verified']) : query.eq('user_id', user!.id);
      if (review) query = query.order('status', { ascending: true });
      query = query.order('created_at', { ascending: false });
      const { data, error } = await query.range(page * 50, page * 50 + 49);
      if (error) throw new Error(error.message);
      const claims = (data ?? []) as unknown as ListingOwnerClaim[];
      if (!review || claims.length === 0) return claims;
      const slugs = new Map<string, string>();
      for (const type of new Set(claims.map((claim) => claim.entity_type))) {
        const ids = claims.filter((claim) => claim.entity_type === type).map((claim) => claim.entity_id);
        const { data: rows } = await untypedFrom(type).select('id,slug').in('id', ids);
        for (const row of (rows ?? []) as unknown as Array<{ id: string; slug: string | null }>) {
          if (row.slug) slugs.set(`${type}:${row.id}`, row.slug);
        }
      }
      return claims.map((claim) => ({
        ...claim,
        listing_slug: slugs.get(`${claim.entity_type}:${claim.entity_id}`) ?? null,
      }));
    },
```

- [ ] **Step 3: Add the options hook**

Append to `src/hooks/useListingOwnership.ts`:

```ts
export function useListingOwnershipOptions(type: OwnerListingType | null, id: string | null) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['listing-ownership-options', user?.id, type, id],
    enabled: Boolean(user && type && id),
    queryFn: async () => {
      const { data, error } = await untypedRpc<{ domain_match: boolean }>('listing_ownership_options', {
        p_type: type,
        p_id: id,
      });
      if (error) throw new Error(error.message);
      return data ?? { domain_match: false };
    },
  });
}
```

- [ ] **Step 4: Add the `domainClaim` action**

In `useListingOwnershipAction`, add to the `OwnershipAction` union:

```ts
  | { kind: 'domainClaim'; type: OwnerListingType; id: string }
```

and put this branch first in the `mutationFn` conditional chain (before `action.kind === 'request'`):

```ts
      const request =
        action.kind === 'domainClaim'
          ? untypedRpc('claim_listing_by_email_domain', { p_type: action.type, p_id: action.id })
          : action.kind === 'request'
```

(keep the rest of the existing chain unchanged after `: action.kind === 'request'`).

- [ ] **Step 5: Typecheck**

Run: `npm run typecheck`
Expected: exits 0 (no new errors over the baseline).

- [ ] **Step 6: Commit**

```bash
git add src/lib/listingOwnership.ts src/hooks/useListingOwnership.ts
git commit -m "Listing claims: review slugs, ownership options, domain-claim action"
```

---

### Task 6: UI — review link and domain-claim button

**Files:**
- Modify: `src/components/hub/modules/ListingsModule.tsx`
- Create: `src/components/hub/modules/__tests__/ListingsModule.test.tsx`

- [ ] **Step 1: Write the failing test**

Create `src/components/hub/modules/__tests__/ListingsModule.test.tsx`:

```tsx
/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const state = vi.hoisted(() => ({
  claims: [] as Array<Record<string, unknown>>,
  domainMatch: false,
  mutate: vi.fn(),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, fallback?: unknown) => (typeof fallback === 'string' ? fallback : key) }),
}));
vi.mock('@/components/routing/LocalizedLink', () => ({
  LocalizedLink: ({ to, children, className }: { to: string; children: React.ReactNode; className?: string }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'admin-1' }, loading: false }) }));
vi.mock('@/hooks/useAdminRoles', () => ({ useAdminRoles: () => ({ isAdmin: true, loading: false }) }));
vi.mock('@/hooks/useListingOwnership', () => ({
  useListingOwnership: () => ({ data: state.claims, isPending: false, error: null, refetch: vi.fn() }),
  useOwnedListing: () => ({ data: undefined, isLoading: false }),
  useListingOwnershipOptions: () => ({ data: { domain_match: state.domainMatch } }),
  useListingOwnershipAction: () => ({ mutate: state.mutate, isPending: false, isSuccess: false, error: null }),
}));

import type React from 'react';
import { ListingsModule } from '../ListingsModule';

const claim = {
  id: 'c1',
  entity_type: 'venues',
  entity_id: '11111111-1111-1111-1111-111111111111',
  user_id: 'u2',
  contact_email: 'owner@bar.example',
  listing_name: 'Bar Example',
  evidence_url: 'https://bar.example/team',
  evidence_notes: 'I run this bar, see the team page.',
  status: 'pending',
  review_notes: null,
  created_at: '2026-12-13T00:00:00Z',
  listing_slug: 'bar-example',
};

describe('ListingsModule', () => {
  beforeEach(() => {
    state.claims = [];
    state.domainMatch = false;
    state.mutate.mockReset();
  });

  it('links review rows to the listing slug, not its id', () => {
    state.claims = [claim];
    render(
      <MemoryRouter>
        <ListingsModule review />
      </MemoryRouter>,
    );
    const link = screen.getByRole('link', { name: 'View listing' });
    expect(link.getAttribute('href')).toContain('/venues/bar-example');
    expect(link.getAttribute('href')).not.toContain(claim.entity_id);
  });

  it('offers one-click verification when the email domain matches', () => {
    state.domainMatch = true;
    render(
      <MemoryRouter initialEntries={['/hub/listings?type=venues&id=22222222-2222-2222-2222-222222222222&name=Bar%20Example']}>
        <ListingsModule />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Verify with my email domain' }));
    expect(state.mutate).toHaveBeenCalledWith({
      kind: 'domainClaim',
      type: 'venues',
      id: '22222222-2222-2222-2222-222222222222',
    });
  });

  it('hides the domain button when the domain does not match', () => {
    render(
      <MemoryRouter initialEntries={['/hub/listings?type=venues&id=22222222-2222-2222-2222-222222222222&name=Bar%20Example']}>
        <ListingsModule />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('button', { name: 'Verify with my email domain' })).toBeNull();
  });
});
```

- [ ] **Step 2: Run to see it fail**

Run: `npx vitest run src/components/hub/modules/__tests__/ListingsModule.test.tsx`
Expected: FAIL — the first test sees the entity id in the href, the second finds no button. (`ListingsModule` is a named export; `ClaimForm` only renders when `id` is a UUID and the claims query is not pending, which the mocks satisfy.)

- [ ] **Step 3: Fix the review link**

In `src/components/hub/modules/ListingsModule.tsx`, replace the review-mode link (currently `to={listingPublicPath(claim.entity_type, claim.entity_id)}`) with:

```tsx
          {claim.listing_slug ? (
            <LocalizedLink
              className="underline"
              to={listingPublicPath(claim.entity_type, claim.listing_slug)}
            >
              {t('ownership.view', 'View listing')}
            </LocalizedLink>
          ) : (
            <p className="text-sm text-muted-foreground">
              {t('ownership.listingGone', 'Listing no longer published')}
            </p>
          )}
```

- [ ] **Step 4: Add the domain-claim button to `ClaimForm`**

In `ClaimForm`, after `const action = useListingOwnershipAction();` add:

```tsx
  const options = useListingOwnershipOptions(type, id);
```

and directly below the `<h2>` heading add:

```tsx
      {options.data?.domain_match && (
        <div className="grid gap-2 rounded-element bg-muted p-4">
          <p>
            {t(
              'ownership.domainMatchHelp',
              "Your account email uses this listing's website domain. You can verify ownership right away.",
            )}
          </p>
          <Button
            type="button"
            onClick={() => action.mutate({ kind: 'domainClaim', type, id })}
            disabled={action.isPending}
          >
            {t('ownership.domainMatchVerify', 'Verify with my email domain')}
          </Button>
        </div>
      )}
```

Add `useListingOwnershipOptions` to the existing import from `@/hooks/useListingOwnership`.

- [ ] **Step 5: Run the test to see it pass**

Run: `npx vitest run src/components/hub/modules/__tests__/ListingsModule.test.tsx`
Expected: 3 passed.

- [ ] **Step 6: Commit**

```bash
git add src/components/hub/modules/ListingsModule.tsx src/components/hub/modules/__tests__/ListingsModule.test.tsx
git commit -m "Listing claims: working review links and one-click domain verification"
```

---

### Task 7: Locale keys

**Files:**
- Modify: `src/i18n/locales/en.json`, `src/i18n/locales/de.json` (then generated: other locales, `public/locales/*.json`)

- [ ] **Step 1: Add the keys to `en.json` and `de.json`** under the existing `ownership` object:

`en.json`:
```json
"domainMatchHelp": "Your account email uses this listing's website domain. You can verify ownership right away.",
"domainMatchVerify": "Verify with my email domain",
"listingGone": "Listing no longer published"
```

`de.json`:
```json
"domainMatchHelp": "Deine Konto-E-Mail nutzt die Domain der Website dieses Eintrags. Du kannst die Inhaberschaft sofort bestätigen.",
"domainMatchVerify": "Mit meiner E-Mail-Domain bestätigen",
"listingGone": "Eintrag nicht mehr veröffentlicht"
```

- [ ] **Step 2: Fill the other locales and regenerate `public/locales`**

Run: `npm run i18n:fill && npm run i18n:sync && npm run i18n:check`
Expected: all three exit 0.

- [ ] **Step 3: Commit both trees**

```bash
git add src/i18n/locales public/locales
git commit -m "Listing claims: locale keys"
git show HEAD --stat
```
Expected: the stat lists files under both `src/i18n/locales/` and `public/locales/`.

---

### Task 8: Verify, open the PR, deploy check

- [ ] **Step 1: Full local checks**

Run: `npm run lint && npm run typecheck && npx vitest run src/components/hub src/hooks && python3 supabase/tests/isolated/run_listing_owner_management.py`
Expected: all exit 0; harness ends with `PASS`.

- [ ] **Step 2: Re-check the migration version against main before pushing**

Run: `git fetch origin && git diff --name-only HEAD origin/main -- supabase/migrations/ | tail -5 && node scripts/next-migration-version.mjs`
Expected: no other file shares this migration's version. If the printed next version sorts above ours, renumber: `node scripts/next-migration-version.mjs --renumber supabase/migrations/<ours>.sql`.

- [ ] **Step 3: Push and open the PR**

```bash
git push -u origin claude/ownership-claims-email-efb1b5
gh pr create --title "Listing claims: email-domain verification, claimant status emails, review link fix" --body "$(cat <<'EOF'
PR 1 of docs/superpowers/specs/2026-12-13-listing-claim-invitations-design.md.

- Claimants whose confirmed account email uses the listing's own website domain (organizations, venues, hotels) become the verified owner without admin review. Freemail domains never match.
- Claimants get an email when their claim is received, verified, declined or revoked.
- The "View listing" link on /admin/ownership used the listing id as a slug; it now resolves the slug.

Tests: supabase/tests/listing_owner_domain_claims.sql (run by supabase/tests/isolated/run_listing_owner_management.py), ListingsModule.test.tsx.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

- [ ] **Step 4: After merge, verify on prod**

1. `select version, name from supabase_migrations.schema_migrations where name = 'listing_owner_domain_claims';` returns one row (check by name).
2. `select public.listing_claim_domain_matches('info@barxy.ch','https://www.barxy.ch');` returns `true`.
3. Open `https://queer.guide/admin/ownership` signed in as admin; with no claims the page shows the empty state, no errors in the console.
