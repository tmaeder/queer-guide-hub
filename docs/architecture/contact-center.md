# Contact center

`/admin/postfach` unifies public role email, contact submissions and feedback/corrections as support tickets. Internal staff messages remain available through the Staff messages action; their existing sender/recipient privacy and compose flow remain intact.

Each intake creates one ticket referencing its original source, plus an automation event. Routing checks category, recipient mailbox and subject in order: safety, legal/privacy, technical, partnerships, general. Rules configure priority and first-response hours for future tickets; disabled queues fall back to general. Targets start at receipt, not import time. Backfill preserves completed reports and archived contacts. Source records are not rewritten during import.

The contact form writes only to `contact_submissions`; its insert trigger creates the ticket directly. It does not send a notification to `support@queer.guide`, because public-role email ingestion would import that notification as a second customer ticket. Genuine inbound email continues through the existing email intake.

Agents can assign tickets to admins, change queue/priority, mark open/waiting/resolved, leave private notes, use reply templates, and inspect delivery history. Resolving/restoring also updates the existing archive. Legacy archive/report decisions synchronize back into tickets. Accepted outbound delivery fulfills the first-response target and moves open tickets to waiting; queued/failed replies do not. The existing idempotent reply/outbox pipeline continues to determine recipient and sender server-side. No messages are sent by intake automation.

Set a ticket’s status to **Spam** to archive its source and remove it from active queues. The **Spam** view lists marked tickets. Choose another status to clear the mark. The ticket and its activity history remain available.

Views, search, channel, queue, page and ticket links live in URL parameters. Filtering and pagination happen on the server; counts describe the complete source population. Selected ticket links load independently so resolved tickets remain readable outside active views. Replies are queried by ticket rather than a global recent-history cap.

Tickets, rules, activity and RPCs require a current admin role from `user_roles`. Direct writes and trigger entry points are not exposed to authenticated clients. Ticket changes carry a version to reject stale writes. Source erasure cascades into its ticket and notes. Original customer bodies remain in source tables and render as literal text.

Migration was applied with Supabase MCP and recorded by the platform as `20261212122326_contact_center`; the committed filename matches that recorded version. The initial local allocation was replaced with this platform-assigned version before commit.

Verification:

- `python3 supabase/tests/isolated/run_contact_center.py`: PostgreSQL fixture applying the exact migration; routing, replay, targets, assignment, stale edits, archive/restore, notes, search, rule fallback, source erasure, authorization, RLS and delivery transitions. Also included in CI.
- Contact center, existing staff mailbox, priority helpers and navigation unit tests.
- ESLint, frontend typecheck ratchet and production build.

This release implements the support workspace and intake rules. Additional channels such as WhatsApp or telephony require separate provider integration; intake automation does not send customer replies or claim AI-generated answers.

Search matches words in any order, ignores accents, includes private notes and reply history, and ranks exact ticket numbers, subjects and contacts first. Searching the default inbox includes resolved requests; explicitly selected views remain scoped.

Requester context distinguishes authenticated submissions from unverified email matches. Staff can open existing account management, inspect previous tickets, find public content, link records and insert canonical URLs into replies. Linking does not publish or modify content. Gated content and user records are excluded from suggestions.

Reply drafts persist per staff member and ticket. Sending locks text and request identity before calling the existing idempotent delivery pipeline; ambiguous attempts retain their identity across reloads. Resetting an attempt requires a confirmed terminal delivery failure. Missing delivery history remains ambiguous and keeps the original request identity.

AI suggestions support drafting, polishing, shortening and translation. The existing model gateway and a daily allocation govern generation. Only the original request, accepted replies, operator draft and linked public facts enter model context; private notes, related requests and account data stay out. Suggestions require explicit insertion and staff review before sending. The endpoint verifies current administrator access and never dispatches email.
