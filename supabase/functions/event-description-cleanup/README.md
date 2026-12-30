# Event description cleanup

Self-authenticated internal/admin endpoint. `verify_jwt=false` permits Vault's
`x-internal-secret` through the gateway; the handler still rejects unauthorized
requests before any database operation. POST only.

The private queue receives every inserted or changed event description/title.
The initial seed includes all canonical nonempty descriptions, with active
events first. `pending` cleans markup, escaped newlines, known standalone controls
and repeated prose. Foreign/mixed-language and verbose descriptions enter the
`editorial` stage. Edition conflicts and uncertain changes remain unchanged and
appear as `description_cleanup_review` in the existing event-quality inbox.

Editorial edits must preserve numeric/contact facts, pass the shared mechanical
checks and pass a separate strong-model check for supported claims, English
prose and preservation of practical details. Model commentary about missing
information is rejected. Language detection is conservative and heuristic; it
does not prove the language of every possible source.
Both the title and source are supplied to the independent verifier. Formatting
preserves HTML anchor destinations and Markdown link URLs as readable text.

## Operation

POST `{ "batch_size": 100 }` processes a formatting batch, capped at 100.
POST `{ "stage": "editorial" }` claims up to twenty editorial items, reusing
verified exact matches and making at most one new edit/verification pair.
Add `"active_only": true` to process only active-priority jobs, for example
`{ "stage": "editorial", "batch_size": 1, "active_only": true }` for a final
active-record pass. The default also processes historical records.
POST `{ "dry_run": true, "batch_size": 20 }` previews formatting changes on an
ordered sample of active events without claiming jobs, making model calls or
writing data. It does not preview the editorial model.

Claims use `SKIP LOCKED` and five-minute leases. Writes use transactions of at
most five patches to avoid holding event/search/revision locks for the entire
scan. Source title, description, language and start date must still match.
Snapshot insertion and the corresponding event update are atomic. A failed
batch can be reclaimed after its lease expires; previously committed chunks
remain done. Provider errors retry at most three times, then enter review.
Budget limits defer work without consuming retries. The shared daily budget
is 1,000 model-call units, with two reserved per editorial attempt.

Verified edits are cached privately by exact title, source text and policy
version. Changed source text, another title or a different policy version cannot
reuse the result. Cached edits still pass mechanical validation and each event
gets its own snapshot and compare-before-write check. Items yielded after the
single model slot are deferred briefly without consuming retries. Historical
founding/legal dates and title seasons such as 2026–27 are distinguished from
conflicting current-edition dates.

Registered, tracked app automations are `event_description_pending` (every
minute) and `event_description_editorial` (every two minutes). Both commands
check the registry kill switch before dispatch. Their runs enter the existing
automation ledger, reaper and failure tracking.

```sql
select state, priority, count(*)
from api_private.event_description_jobs group by state, priority;
select count(distinct event_id) from api_private.event_description_backups;
```

To stop processing, disable both registry rows and unschedule their cron jobs.
For a rollback, first stop processing, then choose a snapshot from
`api_private.event_description_backups`. Restore only when the current
description and language still equal that snapshot's `cleaned` values, so later
editor changes survive. Restore `original.description` and
`original.content_language`. Restored text is automatically queued and will be
processed again if the automations are re-enabled. Backups are service-only and
retain each distinct pre-edit source. Existing content revision history also
records event changes.

## Verification

Run the event-description and news-text Vitest suites together (the HTML scanner
is shared). `supabase/tests/event_description_cleanup.sql` checks atomic
snapshots, stale-write protection, re-import enqueueing, budget deferral,
bounded retries, review-inbox visibility and privileges in a rollback-only
transaction on a migrated database containing an event.
