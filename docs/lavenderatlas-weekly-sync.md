# Lavender Atlas backend sync

The enabled lavenderatlas-weekly-sync pipeline runs Monday at 03:30 UTC. It uses source-lavenderatlas for a resumable source crawl, then run-scoped venue and event validation, deduplication, review and commit steps. The scheduler is the existing admin automation/pg_cron system, not a desktop automation.

The implementation is in supabase/functions/source-lavenderatlas and migrations 20261118172705, 20261118180000 and 20261118181200. The last migration enables scheduling after deployment and verification. Deploy source-lavenderatlas and the compatible pipeline-executor before enabling it on a fresh environment. Both functions enforce internal/admin authentication in their handlers.

## Behavior

- Discover active city slugs from the index and fetch each directory and events page, at most four pages per invocation. Checkpoint cursor includes the city snapshot, page offset and counts.
- Source UUID identifies one staging row. A fingerprint of the upstream record and guide-city identity determines deltas. Seeing an unchanged row updates source last_seen_at without reopening a review.
- Preserve manual decisions and existing identity/location/date facts. Changed upstream facts become audited review proposals. Undated event series and inactive listings stay in review. Missing upstream records do not delete canonical content.
- Process only this source and run. Use the shared validator/dedup decision engine and standard item commit functions. Canonical fields retain the standard commit/merge policy.
- Commit each checkpoint and next queue message in one transaction. Fence late responses by revision; lease batches for three minutes; retry errors with bounded backoff. A five-minute recovery automation requeues expired work. Per-request timeouts are separate from the 24-hour whole-run limit.

## Operations

Use the normal admin pipeline start action with pipeline_name lavenderatlas-weekly-sync. Overlapping starts return the existing run. For a small pilot, pass context.lavenderatlas_cities containing actual source slugs, for example ["zurich","amsterdam","berlin"]. The weekly default has no city restriction. A dry-run previews parsing without staging or committing.

Inspect pipeline_runs.node_states for cursor progress, errors, retries and completion; ingestion_events and review_queue contain record-level decisions. ingestion_sources tracks last_run_at, last_success_at and last_error. Cron run tracking covers the start request; pipeline_runs records the full crawl outcome.

To stop processing, set ingestion_sources.is_enabled=false for slug lavenderatlas. Disable admin_automations slug lavenderatlas_weekly_sync and reconcile with sync_automations_to_cron(true) to stop scheduled starts. Recovery respects the source switch. Re-enable both after resolving the problem. Failed runs remain visible; the next enabled start recovers eligible pending work through source observations.

## Verification

Run Deno tests for source-lavenderatlas/parse.test.ts and _shared/pipeline-continuation.test.ts, with --no-config --no-lock --node-modules-dir=none when the repository's Node setup interferes. Type-check source-lavenderatlas/index.ts and pipeline-executor/index.ts. supabase/tests/lavenderatlas_pipeline.sql exercises source idempotence, protected changes, dedup/review/commit, leases and continuation inside a rolled-back transaction against the migrated schema.

On 18 November 2026, all 782 cached city pages parsed to the original 4,915 UUIDs. A live three-city pilot completed all nine nodes, observing 192 unchanged records across six pages. Scheduling was enabled after these checks. The held-record review report and snapshots are in outputs/lavender-atlas-review-2026-11-18 in the parent workspace.
