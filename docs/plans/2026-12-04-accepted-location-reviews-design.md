# Preserve accepted event location reviews

Owner approved preserving accepted location decisions until source evidence changes on 2026-12-04.

The venue-link producer currently recreates pending cases even when the native event-quality issue has an accepted disposition with matching evidence. Honor that existing disposition only when its native evidence hash matches the current venue name and city, its review has a note and timestamp, and no open conflicting issue or governance hold exists. Resolve only untouched automatically generated duplicate cases; preserve manual holds and reviewer-marked cases.

Invalidate accepted location issues when event location, occurrence, source identity, source URLs, description, or field provenance changes. Keep original evidence and decision notes as history, mark the issue resolved, and let normal producers reopen review. Ignore unrelated timestamp and image changes.

Use a forward migration with guarded patches to the deployed reconciler, a private helper, and an event-update trigger. No existing event content or venue links change. Verify repeated runs, evidence changes, hard blockers, manual holds, and migration reapplication in PostgreSQL tests. Deploy through normal CI after the coordinated release hold lifts, then run a bounded live canary.
