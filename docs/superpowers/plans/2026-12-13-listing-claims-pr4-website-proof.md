# Listing claims PR 4: verify ownership with a tag or file on the listing's website

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. TDD; one commit per task.

**Goal:** A signed-in claimant of a venue, organization or hotel gets a personal code, places it on the listing's website (a `<meta name="queerguide-verification" content="CODE">` tag on the listing's website page, or a file `https://<host>/.well-known/queerguide-verification.txt` containing the code), clicks "Check my website", and becomes the verified owner — or gets a pending claim with the reason when the listing needs review.

**Spec:** `docs/superpowers/specs/2026-12-13-listing-claim-invitations-design.md` (path D). Builds on the live listing-claim migrations (`99991797087059`, `99991797180082`, `99991797183152`, plus PR 3's outreach migration on its branch/main). Read them.

## Task A — SQL (`node scripts/next-migration-version.mjs --create listing_claim_website_proof`)

Tests in `supabase/tests/listing_claim_website_proof.sql`, wired into `supabase/tests/isolated/run_listing_owner_management.py` like the others.

1. Table `listing_claim_website_codes(entity_type text check in ('organizations','venues','hotels'), entity_id uuid, user_id uuid references auth.users on delete cascade, code text not null unique, created_at, checked_at, check_result text, primary key(entity_type, entity_id, user_id))`. RLS on, no client access.
2. `listing_claim_website_code(p_type, p_id) returns jsonb` (authenticated, confirmed email): same eligibility as the other claim paths (listing published via `listing_owner_snapshot`, has a website, no verified owner, caller not rejected/revoked for it). Returns `{code, website, meta_tag, well_known_url}`; creates the code once (`'qg-' || encode(extensions.gen_random_bytes(12),'hex')`) and returns the same code afterwards.
3. `verify_listing_claim_by_website(p_type, p_id, p_user uuid, p_method text) returns jsonb` — **service_role only** (revoke from public/anon/authenticated; check `request.jwt.claims->>'role' = 'service_role'` or no-JWT non-authenticator session, same rule as PR 3's caller helper — reuse it if it exists on main). Called by the edge function after it found the code. Re-checks eligibility, takes the listing advisory lock, computes the reason: `safety_gated` → review; website changed in the last 30 days (`content_revisions`) → review; another verified owner → review; else verified. Upserts `listing_owner_claims` like `accept_listing_claim_invitation` (keep a pending manual claim's evidence by appending; 20-pending cap for new pending claims; rejected/revoked stay refused), evidence_url = the listing website, notes "Confirmed control of the listing website (<method>)". Audit `verified_by_website` / `requested_by_website`. Stamps `checked_at/check_result` on the code row. Returns `{claim_id, status}`.
4. `record_listing_claim_website_check(p_type, p_id, p_user, p_result text)` — service only; stamps a failed check (`not_found`, `fetch_failed`, …) so the UI can show the last result. Rate limit: `listing_claim_website_code` and the edge function together allow at most 10 checks per user per hour — enforce in a service RPC `listing_claim_website_check_allowed(p_user)` or inside `record_…`.
5. `listing_ownership_options` gains `website_proof_available boolean` (listing has a website, not gated, no verified owner, caller confirmed). Restate from the live definition in `99991797183152` (keep all existing keys and grants).

Tests: code is stable per user+listing and differs between users; non-confirmed / anon refused; service-only RPCs refuse authenticated callers; verify → verified for a plain listing, pending for gated / recently changed website / existing owner; evidence append; rejected stays refused; options key.

## Task B — Edge function `supabase/functions/listing-website-proof/index.ts`

Read 2–3 existing user-facing edge functions that verify the caller's JWT and call RPCs with the service role (grep `auth.getUser(` in `supabase/functions/*/index.ts`) and follow their CORS (`_shared/cors` or equivalent), auth, and error patterns. Add `[functions.listing-website-proof]` to `supabase/config.toml` only if the pattern requires it (user JWT functions usually keep `verify_jwt = true`).

Flow: POST `{type, id}` with the user's JWT → `auth.getUser` → service client calls `listing_claim_website_check_allowed` (429 if not) → read the code row + listing website via a service RPC (add `listing_claim_website_code_for(p_type,p_id,p_user)` service-only in Task A if needed) → fetch:
- Only `https:` (upgrade `http:` to `https:`); hostname must not be an IP literal, `localhost`, or end in `.local`/`.internal`.
- `redirect: 'manual'`; follow at most 3 redirects, each must stay on the same registrable host (same host or `www.` variant).
- 8 s total timeout (AbortController); read at most 256 KB of the body.
- Meta tag: parse `<meta name="queerguide-verification" content="...">` (case-insensitive, attribute order either way) from the listing's website URL itself.
- File: `https://<host>/.well-known/queerguide-verification.txt`, trimmed content equals the code (allow the code on any line).
- Match → `verify_listing_claim_by_website(type,id,user,'meta'|'file')`; return its result. No match → `record_listing_claim_website_check(…,'not_found')`, 200 `{status:'not_found'}`. Fetch errors → `'fetch_failed'`.
Put the pure parts (URL safety check, meta parsing, file matching, redirect host check) in `supabase/functions/_shared/website-proof.ts` with Deno tests `website-proof.test.ts` (run by `npm run test:functions` discovery).

## Task C — Frontend

In the claim form (`src/components/hub/modules/ListingsModule.tsx`), when `options.website_proof_available`: a "Verify with my website" block → "Get my code" (calls `listing_claim_website_code`) → shows the meta tag and the file URL + content with copy buttons, and "Check my website" (invokes the edge function via the existing supabase functions client pattern used elsewhere in `src/hooks`) → shows verified / pending / not found / fetch failed / too many checks. Hooks in `src/hooks/useListingOwnership.ts`. Tests in `src/components/hub/__tests__/ListingsModule.test.tsx`. Locale keys `ownership.website.*` in all 11 src locales (real translations), `npm run i18n:sync && npm run i18n:check`.

## Verification (controller)

Harness PASS, `npm run test:functions` (or `deno test` for the new shared file), vitest hub/hooks, typecheck (no new errors), eslint, i18n:check; prod dry run of the migration in a rolled-back transaction; after merge, call the deployed function against a listing whose site does not carry a code and expect `not_found`.
