# Email ingestion architecture

Spec for forward-by-email submission. Implementation is in
`workers/email-ingest/`; this document captures the routing logic,
trust model, and the contract with `community_submissions`.

## Goals

- Anyone can forward an email (flyer, press release, link, photo)
  to a queer.guide address; it lands in the admin inbox like any
  other submission.
- Distinguish trusted senders (admins, partners) from cold forwards.
- No mailbox of last resort: if the address can't be parsed,
  the row is still created with `status='pending'` and the raw
  blob preserved.

## Inbound flow

```
sender → MX (Cloudflare Email Routing)
       → Worker `email-ingest` (POST from CF Email Workers)
         ├─ parse MIME (postal-mime)
         ├─ classify route from To: address
         ├─ extract body + attachments
         ├─ upload attachments → R2 `ingestion-media`
         └─ insert community_submissions row
```

### Address routing

| To: address                          | content_type   | trust | notes |
|--------------------------------------|----------------|-------|-------|
| `submit@queer.guide`                 | event/venue    | low   | default; runs through full pipeline |
| `tip@queer.guide`                    | tag (general)  | low   | freeform; review-gate forces pending |
| `press@queer.guide`                  | news           | low   | sets `platform='email'`, `sub_source_type='forwarded'` |
| `bug@queer.guide` / `feedback@…`     | feedback       | low   | maps to existing feedback flow |
| anything else                        | tag            | low   | catch-all; reviewer reroutes |

Trusted senders are identified by exact match on
`config.email_trusted_senders` (admin-managed JSONB). Trusted
forwards get `permission_level='public_share'`; everything else
defaults to `community_only`.

## Field mapping

| MIME field                  | community_submissions column           |
|-----------------------------|----------------------------------------|
| `Subject`                   | `data.title`                           |
| `text/plain` body           | `raw_text`                             |
| `text/html` body            | `raw_html`                             |
| `From: name <addr>`         | `submitter_metadata.from`              |
| `Message-ID`                | `submitter_metadata.message_id` + dedup key |
| Inline + attached images    | `media_urls[]`, `media_storage_paths[]` |
| Forwarded-from headers      | `submitter_metadata.forward_origin`    |

## Trust & abuse

- **DKIM/SPF**: rely on CF Email Routing — fail-closed: messages
  failing both are dropped (logged to `ingestion_events`, no row
  created).
- **Rate limit**: per `From:` mailbox, 50/h (matches `analyze-flyer`
  user limit × 2.5; tunable via `EMAIL_RATE_LIMIT_PER_HOUR`).
- **Attachment size**: 10 MB total per message; oversize attachments
  are stripped and noted in `media_processing_errors`.
- **Reply-confirmation** (P2): if the sender is unknown,
  reply with a one-time confirmation link. Clicking it elevates
  `permission_level` from `community_only` to `submitter_consent`.

## Idempotency

`Message-ID` is hashed into `community_submissions.fingerprint`.
Re-deliveries (CF retries, BCC dupes) hit the existing UNIQUE
constraint on `fingerprint` and are silently ignored.

## Open questions / follow-ups

- Threaded replies: today we only store the first email of a thread.
  P2: append later messages to the same submission via `In-Reply-To`.
- HTML sanitisation for admin preview lives in `_shared/html.ts`;
  we should add a stricter allow-list before exposing raw HTML in
  the kanban drawer.
- Trusted-sender list is currently `config.email_trusted_senders`
  (free-form). Convert to a typed table when the partner programme
  ships.

## Public contact mail routing (2026-12-11)

The apex Cloudflare catch-all runs `queer-guide-worker-travel-inbox`. Its
`PUBLIC_ADMIN_LOCAL_PARTS` list routes public role addresses to the existing
Staff messages → Inbox (`/admin/postfach`), before
username resolution. This includes every address found in published CMS pages
and translations: accessibility, bugs, dmca, hello, legal, partnerships, press,
privacy, safety, security, support, and values. Contact, info and standard
operational aliases are also covered. Plus tags and case variants resolve to
the same canonical role address.

`info@queer.guide` has an explicit Cloudflare rule targeting this same worker.
`ingest@queer.guide` retains its separate `email-ingest` extraction worker.
Personal user addresses and trip subdomain routes retain their existing flows.

Staff messages reads the existing admin-only records directly, including earlier
deliveries, and refreshes every 30 seconds. Email history remains available for
operational inspection at `/admin/pipelines?tab=sources&sub=email`.

Role messages are stored in admin-only `email_ingestions` with
`status='no_content'`: this means no event/venue extraction, not an empty email.
Sender, recipient, subject, text and HTML are retained. Original MIME, including
attachments, is stored privately at `admin-inbound-email/<id>.eml` in the
`queer-guide-private-images` R2 bucket. Its path and attachment metadata appear
in `ai_extraction`. Storage/database failures propagate for SMTP retry. Stable
IDs deduplicate retries separately for each recipient. The 5 MB message cap and
60 messages per sender/recipient/hour protect intake.

Verification: 69 worker tests and TypeScript passed. Real SMTP checks from an
external mailbox delivered to all 14 published/contact addresses, confirmed in
production `email_ingestions`, each with a private original-message path.
Worker deployment: `6e1feffa-94e3-42a0-9cc5-b5416ff91863`.

### Contact forms in Staff messages

Staff messages → Inbox also reads `contact_submissions` and user feedback or
correction records from `community_submissions`, with separate queries so one
source failing does not hide the others. This covers `/contact`, the shared
“Contact the team” launcher, and legacy safety/bug contact links that open the
feedback form. All categories and historical submissions are included. These
records remain in their existing tables and review workflows; displaying them
requires no notification email or copied rows. All three intake queries are
admin-only and refresh every 30 seconds.

### Replies from Staff messages

The Reply control sends through `reply-to-staff-message`. The handler verifies
the user JWT and admin role; clients submit only source type, source ID, reply
body and a stable request UUID. `staff_reply_prepare` resolves the recipient
from the stored email/contact/report, chooses the original public mailbox as
sender for emails (support@ for forms), and atomically records the reply with
the durable email outbox. A repeated UUID cannot change content or enqueue a
second delivery. New inbound emails retain Reply-To and Message-ID metadata.

Replies appear below the original message and in Sent, with the outbox's actual
delivery status. Queued/uncertain delivery is shown as pending, never as sent.
Authenticated reports can use the submitter's verified account email. Anonymous
reports without an email explicitly show no reply address. Internal staff
replies use the existing admin_messages thread and recipient checks.
