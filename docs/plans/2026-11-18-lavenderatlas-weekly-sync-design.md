# Lavender Atlas weekly backend pipeline

Approved by the project owner on 2026-11-18 in the Codex chat.

Run weekly on Monday at 03:30 UTC through the existing backend automation registry and pipeline executor. A dedicated source adapter reads the public server-rendered city index, city directories and city event pages. It evaluates a whitelist of literal AST nodes, never source JavaScript. Public source UUIDs remain unchanged, matching the initial import.

The source node checkpoints bounded page batches. An opt-in resumable-node contract stores a continuation cursor and enqueues the same node until all pages finish; dependent nodes cannot advance early. Processing nodes drain bounded, run-scoped venue and event cohorts through validation, deduplication, review and the existing item commit functions. Runs expose counts, failures and progress in the existing pipeline backend. Retry partial work; do not report a truncated crawl as complete.

Refresh comparisons hash source facts independently of normalized corrections. Unchanged records update observation timestamps without reopening their reviews. Preserve manual corrections, reclassifications, exclusions and externally researched dates; changed source payloads on reviewed rows become review proposals. New undated listings remain reviewable without invented dates. Existing canonical fields use the standard conservative commit behavior; conflicting identity or occurrence-date changes require review. Source disappearance does not delete a canonical entity.

The registry provides the disable switch. All handlers require an internal caller or administrator; database RPCs are restricted to the service role. No new public client credentials or external scheduled script is required.

Validation covers real cached source pages, malformed or executable payload rejection, stable IDs and hashes, time precision, mixed venue/event classification, repeated batches, manual-review preservation, partial crawl continuation, run isolation and authenticated live dry runs. Enable scheduling only after checks pass.
