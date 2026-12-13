# Listing claim invitations and verification — design

Date: 2026-12-13. Status: approved in brainstorming, awaiting spec review.

## Problem

`/admin/ownership` and the claim form at `/hub/listings` (migration
`99991797087059_verified_listing_owners.sql`) have been live since early
December. `listing_owner_claims` holds **0 rows**. The only verification is an
evidence URL plus notes, reviewed by hand. Listing owners do not know they can
claim, and the claim needs an admin even when the claimant can prove control
of the listed email or website.

Measured on prod, 2026-12-13:

| Fact | Value |
|---|---|
| Live venues with an email | 5,094 |
| ... email domain equals website domain | 2,828 |
| ... freemail (gmail, gmx, ...) | 1,256 |
| ... `safety_gated` | 31 |
| Organizations with an email | 2,467 (1,811 not a venue's shadow org) |
| Hotels with an email | 1 |
| Venues with a website / phone / Google place id | 18,154 / 15,561 / 2,105 |
| Venue emails with recorded provenance | 16 |

Events, festivals and personalities have no email column.

## Goals

1. Email listed businesses a link that lets them claim and manage their
   listing. Manual batches first, automatic for new listings later.
2. Add verification paths that do not need an admin when the claimant proves
   control of the listed email or website.
3. Never email a listing in a criminalizing country.

## Non-goals (v1)

- Events, festivals: later, via their organizer organization.
- Personalities: claiming a person is identity verification, with outing risk.
- SMS or phone verification: per-message cost and a new provider.
- Google Business Profile OAuth: needs Google API approval; 2,105 place ids.
- Reviving `organizations.claimed_by` / `claim_status`. `listing_owner_claims`
  stays the one claim system.

## Sending channel

Invitations go through the existing Cloudflare outbox (`sendEmail` →
`email_enqueue` → `email_outbox`). Cloudflare Email Service is transactional
only (its FAQ: "Can I use Email Service for marketing emails? No."), so the
invitation is written as a **data notice**, not marketing:

- It states what queer.guide publishes about the listing and offers three
  actions: manage, correct, "not mine / don't contact me". No promotion.
- One outreach email per listing, ever (database-enforced, see below).
- Global cap of 50 outreach sends per day (manual and automatic combined).
- Auto-pause on any complaint, or a bounce rate above 5% over the last 100
  outreach sends.

Risk accepted by the product owner: if Cloudflare classifies this as
marketing, the whole sending account is at risk. The cap and the auto-pause
are what keep the volume and the complaint signal low.

## Verification ladder

| Path | Trigger | Outcome |
|---|---|---|
| A. Invitation link | Outreach email to the listed address | `trust=auto` → claim `verified`. `trust=review` → claim `pending` |
| B. Code to the listed email | Claimant clicks "Email a link to the listed address" on `/hub/listings` | Same token and trust rule as A. Claimant-initiated, so it is transactional and not subject to the outreach cap or auto-pause |
| C. Domain match | Claimant's confirmed account email domain = listing website domain | Claim `verified` |
| D. Website proof | Meta tag `<meta name="queerguide-verification" content="<code>">` or file `/.well-known/queerguide-verification.txt` on the listing's website | Claim `verified` |
| E. Evidence URL + notes | Existing form | Admin review |

### Trust rule (paths A and B)

`trust = 'auto'` when the registrable domain of the email equals the
registrable domain of the listing's `website` (the `www.` prefix and
subdomains are ignored; a freemail domain never matches). Otherwise
`trust = 'review'`. There is no recorded source for venue emails (16 of 5,094
have provenance), so domain agreement is the stand-in for "the address came
from the business's own site".

Opening the link proves control of the inbox. The signed-in account may use a
different address (a colleague forwarding the link is allowed); the invited
address is recorded on the claim.

## Data model

### `listing_claim_invitations`

| Column | Notes |
|---|---|
| `id` uuid pk | |
| `entity_type` text | `venues`, `organizations`, `hotels` (CHECK) |
| `entity_id` uuid | |
| `email` text | normalized lower-case |
| `trust` text | `auto` / `review`, computed at creation |
| `origin` text | `outreach` / `self_service` |
| `token_hash` text unique | sha256 of the raw token; the raw token exists only in the email |
| `status` text | `sent`, `claimed`, `declined`, `bounced`, `expired` |
| `batch_id` uuid null | groups an admin batch or a cron run |
| `requested_by` uuid null | user for `self_service`, admin for `outreach` |
| `claim_id` uuid null | FK to `listing_owner_claims` once accepted |
| `sent_at`, `expires_at` (sent_at + 30 days), `responded_at`, `created_at` | |

- Unique partial index `(entity_type, entity_id) WHERE origin = 'outreach'`:
  one outreach email per listing, ever.
- RLS: admins select; no direct writes; everything goes through SECURITY
  DEFINER RPCs (same pattern as `listing_owner_claims`).

### `listing_claim_invitation_batches`

`id`, `created_by` (null for cron), `origin` (`admin` / `cron`), `created_at`,
`requested_count`, `sent_count`. Batch counts of claimed / declined / bounced
are computed from the invitations.

## Functions

| Function | Caller | Behaviour |
|---|---|---|
| `listing_claim_invitation_candidates(p_type, p_country_id, p_city_id, p_trust, p_limit, p_offset)` | admin, cron | Eligible listings: public, `duplicate_of_id is null`, not closed, `safety_gated = false`, non-blank email, no verified owner, no outreach invitation, email not in `email_suppressions` or declined. Organizations that are a venue's shadow (`roles = '{venue}'` with `primary_venue_id`) are excluded. Returns computed `trust` |
| `create_listing_claim_invitations(p_items, p_origin)` | edge function (service_role) | Re-checks eligibility row by row, enforces the daily cap and auto-pause for `outreach`, inserts rows, returns raw tokens to the caller only |
| `request_listing_claim_code(p_type, p_id)` | signed-in user | Path B. Creates a `self_service` invitation to the listed email. Limit 3 per user per day and 1 open per listing per user |
| `get_listing_claim_invitation(p_token)` | anon | Listing name, type, city, the masked email, status. Nothing else |
| `accept_listing_claim_invitation(p_token)` | signed-in user with confirmed email | Creates the `listing_owner_claims` row: `verified` for `trust=auto`, `pending` with notes "Accepted via invitation sent to <email>" for `trust=review`. If the listing already has a verified owner, the claim stays `pending`. Marks the invitation `claimed`, writes `listing_owner_audit` |
| `decline_listing_claim_invitation(p_token)` | anon | Marks `declined`; the candidates function then excludes every listing with that address from outreach. Sets `needs_attention` on the listing (where the table has the column) and stamps `enrichment_status.listing_email_disputed` |
| `listing_claim_invite_signals()` | service_role | Sentinel (below) |

Paths C and D extend `request_listing_ownership`. Path C: when the domain
rule matches, the claim is created `verified`. Path D: a new edge function
`listing-website-proof` fetches the listing's website (HTTPS only, 5 s
timeout, 256 KB cap, no redirect off the listing's domain), looks for the
claimant's code, and on a match calls a service_role RPC that verifies the
claim.

A bounce event from `email_delivery_events` for an invitation's outbox row
marks the invitation `bounced`.

## Edge functions

- `listing-claim-invite`: admin (JWT, `is_admin`) or the job runtime. Takes
  listing ids, calls `create_listing_claim_invitations`, renders the template
  per listing, enqueues through `sendEmail` with idempotency key
  `listing-claim:<invitation id>`.
- `listing-website-proof`: path D, described above.

Template `listing_claim_invitation` in `email_templates`, with
`email_template_localizations` for the listing country's language where one
exists, otherwise English. Variables: listing name, city, public URL, claim
URL (`https://queer.guide/claim/<token>`), decline URL.

Status emails to claimants (claim submitted, verified, declined, revoked):
transactional, sent from `review_listing_ownership` and
`accept_listing_claim_invitation` through the outbox.

## Frontend

- `/claim/:token` (new public route): listing summary, "Manage this listing"
  (sign in or sign up, then accept), "This isn't mine / don't contact me"
  (no login). Expired or used tokens show a short message and a link to the
  normal claim form.
- `/hub/listings` claim form: buttons for path B ("Email a link to <masked
  listed address>"), path C (automatic, shown as "Your email matches this
  listing's website"), path D ("Verify via my website", shows the code and
  both placement options), path E (existing form).
- `/admin/ownership`: new "Invite" tab with filters (type, country, city,
  trust), candidate list, selection up to 50, rendered email preview, Send,
  batch history (sent / claimed / declined / bounced), auto-pause banner.
  Claims created from invitations show a "via invitation" badge.
- Fix: `ListingsModule.tsx:271` passes the entity UUID to
  `listingPublicPath`, which expects a slug; the "View listing" link must use
  the slug.

## Automatic phase

`admin_automations` row `listing_claim_invites`, shipped `enabled = false`,
run on the job runtime once a day. It takes candidates created at least 7
days ago (so dedup and the safety gate have run), within the shared daily
cap. Enabling it is a registry update, no deploy.

## Safeguards and sentinel

`listing_claim_invite_signals()` reports outreach sends in the last 24 h,
bounce and complaint counts over the last 100 sends, auto-pause state, and
invitations sent to `safety_gated` listings. `check-pipeline-health.mjs`
hard-fails on any invitation to a `safety_gated` listing, on a missing or
broken probe, and when the cap was exceeded; it warns on auto-pause.

## Testing

- SQL (`supabase/tests/listing_owner_management.sql` harness): eligibility
  excludes gated, owned, invited, suppressed and shadow-org listings; token is
  single-use and expires; `auto` vs `review` outcome; one outreach per
  listing; daily cap; decline suppresses and flags.
- Deno: trust computation (www, subdomains, freemail, missing website),
  website-proof parser (meta tag, well-known file, oversize, off-domain
  redirect).
- Vitest: Invite tab states, `/claim/:token` states, hub claim paths.
- After deploy: one batch to a test address on prod, then one real batch of
  10 `trust=auto` venues.

## Build order (one PR each)

1. Claimant status emails, path C, "View listing" fix.
2. Invitation table and RPCs, path B.
3. `/claim/:token` and the admin Invite tab (manual outreach).
4. Path D, website proof.
5. Automatic phase, shipped disabled.
