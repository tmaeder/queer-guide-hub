# Member privacy and security: discreet mode, account security, data held

Approved 2026-12-08. Three slices, each its own PR, each verified on prod.

## Threats

1. **Outing by people nearby.** Someone who sees the member's phone or inbox: lock-screen notifications, email sender and subject.
2. **Strangers on the platform.** Other members or visitors piecing together who someone is and where they go. Partly handled already by #6367, #6368 and #6369.
3. **Data held.** What we keep, and for how long. Determines the blast radius of a breach.
4. **Account takeover.** Someone getting into the account.

## What exists today (measured 2026-12-08)

- **Push:**
  - Web push for a direct message shows the sender's name and the first 140 characters (`notify_on_direct_message` writes `sender_name` and `preview` into `dm_push_queue`; `push-dispatcher` sends them).
  - Encrypted messages replace the preview, but the name still shows.
  - Trip-reminder and document-expiry pushes show titles.
  - Native APNs is already neutral.
- **Email:** sent from `The Queer Guide <noreply@queer.guide>`, with subjects such as "Unread message on Queer Guide".
- **Notification setting:** there is no way to hide notification content.
- **Two-factor:**
  - TOTP, phone and WebAuthn MFA are enabled in `config.toml`, but there are no screens, so 0 of 22 accounts are enrolled.
  - Passkeys exist.
- **Sessions:**
  - No session list, apart from the E2EE device list.
  - No new-login alert.
  - `auth.sessions` holds 14,722 rows, all with IP and user agent; none expire.
- **Logs:** `security_events`, `access_logs`, `cms_audit_log`, `import_audit_log` and `signup_funnel_events` have no time-based cleanup.
- **Account deletion:** it clears `user_id` on the security tables but leaves IP and user agent.
- **Check-ins:** `venue_checkins` keeps exact coordinates with no expiry. Only the owner and admins can read them.

## Decisions

- Protective behaviour that changes what the member sees is **opt-in, one switch**.
- Account-security and retention changes apply to everyone.

## Slice 1: Discreet mode

- **The setting:** `profiles.privacy_settings.discreet_notifications` (boolean, default false). It appears in Settings → Privacy as "Discreet notifications".
- **Push:**
  - Enforced at send time since 99991798027290: the queue stores ids only, and `claim_dm_push_batch` returns no sender name and no preview for a discreet recipient.
  - `push-dispatcher` sends every type as title "New notification", body "Open the app to read it."
- **Email:**
  - Discreet recipients get sender `Notifications <noreply@kampa.app>`, subject "You have a new notification", and a body that names no person and quotes no text.
  - The `email-delivery` worker chooses the sending domain per message, instead of using the single `SENDER_DOMAIN`.
- **The kampa.app domain:**
  - It is on the same Cloudflare account and already has Email Routing MX, SPF and a Cloudflare DKIM key.
  - Onboarding it to Email Sending adds DNS records and needs explicit approval before it is done.
  - The site shows a neutral "under construction" page.
- **Unchanged:** the in-app notification list, the home-screen name and icon, and the existing quick-exit and hide-screen tools.
- **Checks:**
  - SQL probe: a discreet recipient's queue row carries no name and no preview.
  - Unit tests: push payloads and email subjects and senders for every type.
  - e2e: the switch saves.

## Slice 2: Account security

- **Two-factor (TOTP):**
  - Settings → Security, enrolled with a QR code and a confirmation code.
  - Sign-in prompts for a code when the account has a verified factor.
  - Turning it off requires a code.
  - There are no backup codes.
- **Revised on 2026-12-08, after mapping the sign-in code:**
  - **A passkey is not a recovery path.** Passkey sign-in ends in an email one-time code (`secure-passkey-operations` → `verifyOtp`), so it yields an AAL1 session like a password. A member who loses the authenticator signs in, then support removes the factor (`auth.admin.mfa.deleteFactor`). The screen says so.
  - **Enforced on the server, not only in the app.** `public.mfa_pre_request()` is set as PostgREST's `db_pre_request`, so every API call (tables, views, RPCs, GraphQL) refuses an AAL1 session of an enrolled member. Realtime and Storage bypass PostgREST, so the private tables that stream over realtime, and the private storage buckets, also get a restrictive `mfa_ok()` policy. In the app, `AuthProvider` renders only the code prompt until the session is AAL2.
- **Sessions list:**
  - A definer RPC over `auth.sessions` scoped to `auth.uid()`.
  - Shows a coarse device label from the user agent and last activity to the day; never shows IP addresses.
  - Sign out one session, or all others.
- **New sign-in email:**
  - Sent when a session starts from a device label not seen for that member in 90 days, through the existing transactional outbox.
  - Shows the device label and date (no location) and links to the sessions list.
  - Respects discreet mode.
  - On by default, with an off switch.
- **Not included:** leaked-password check, SMS codes, mandatory 2FA for admins.

## Slice 3: Data held

| Data | Rule |
|---|---|
| Sign-in sessions | Signed out after **90 days** of inactivity (Supabase Auth inactivity timeout, which needs approval to change). A nightly purge removes sessions idle that long. |
| `security_events`, `access_logs`, `cms_audit_log`, `import_audit_log` | Deleted after 180 days |
| `signup_funnel_events` | Deleted after 90 days |
| Account deletion | Also clears `ip_address` and `user_agent` on security and audit rows |
| `venue_checkins` | Coordinates cleared after 30 days; the venue reference is kept |

- **Runs as:** one nightly cron, `privacy_retention_purge`, registered in `admin_automations`, with a cap per run.
- **Sentinel:** reports the oldest row per table, so a stalled purge is visible.

## Order

Slice 1, then 2, then 3. Each slice is complete when its migration has applied on prod (checked by name in `schema_migrations`) and its behaviour has been verified there.

## Follow-up (2026-12-08): security in the UX

- **Recovery codes** replace "support removes the factor": 10 one-time codes made at enrolment (`99991796712710_mfa_recovery_codes.sql`, edge function `mfa-recover`). Support stays the fallback for a member with no codes.
- **Sign-out keeps the message key** unless the member ticks "shared or public computer". Erasing it on every sign-out raised "security code changed" for every contact on routine use.
- **One "Sign out everywhere else"** (Settings → Security → Your protections) ends sessions and removes message keys together.
- **Quick exit** returns as an opt-in member setting (`privacy_settings.quick_exit`), shown on every page. It cannot clear browser history and says so.
- **Discreet notifications** are also offered on push opt-in and on trips to high/critical-risk countries.
- **Recovery-code use is announced**: an email to the member (neutral form when discreet) and `MFA_RECOVERY_CODE_USED` / `MFA_RECOVERY_RATE_LIMITED` in `security_events` (`99991796755200`).
- **Match chats disappear after 7 days by default** (`99991796755206`).
- **"Before you go"** on high/critical-risk trips: discreet notifications, quick exit, and other sign-ins in one card.
