# Queer Connect weekly sync

The backend pipeline `queer-connect-weekly` runs every Monday at 03:00 UTC (04:00 Zurich in winter, 05:00 in summer). It is registered in the existing pipeline builder, ingestion sources, and admin automation registry. The cron job invokes the existing workflow/pipeline executor.

The source-specific DML in `supabase/ops/queer-connect-pipeline-config.sql` sets a three-hour whole-scan budget and connects the visual ports. Apply it after the source migrations when installing into another environment. It was applied without adding production migrations during the coordinated migration hold.

The six sequential nodes collect directory listings, calendar venues, organizers, and event occurrences; verify complete coverage; then apply changes. All source access uses the fixed public Queer Connect API origin. Native IDs (`listing:`, `venue:`, `organizer:`, `event:`) identify records across runs. Source snapshots and per-page checkpoints live in `queer_connect_source_records` and `queer_connect_sync_cursors`. These tables and RPCs allow service-role access only.

Transient fetch failures retry three times, using WordPress’s equivalent `rest_route` query URL on retries. Permanent access errors stop collection. If a later fetch fails after one or more pages were saved, the adapter yields that progress and retries the unsaved page in a fresh invocation. Each successful page is committed atomically with its cursor, then yields through the existing resumable-node continuation contract. Each invocation fetches up to four pages within a bounded time budget, with a 90-second maximum fetch timeout and a 120-second node budget. A subsequent pipeline run resumes recent failed scans; scans older than a day restart. Concurrent collectors are excluded by leases. Changed totals, duplicate source identities, incomplete coverage, or unexpected empty feeds stop application. Records missing from a later scan are retained, never automatically deleted or unpublished.

New identities, source renames, and invalid dates enter the existing staging/review queue with `needs_review` validation status and `pending_review` review status. They are excluded from generic automatic validation. Approved staging identities are adopted on a subsequent run. This pipeline does not automatically publish new profiles.

Reviewed profile fields, editorial descriptions, publication states, geography, and verified corrections are preserved. Known unreviewed profiles can receive missing contact fields. Event dates update only when their current values still match the previous source observation. Known rejected domains and default source coordinates are withheld. Addressless/virtual venue references do not create physical venues. Stable content hashes ignore volatile view counters.

A parent orchestrator can start this child pipeline with `pipeline-executor` and `pipeline_name: queer-connect-weekly`, or invoke the adapter without a `pipeline_run_id`. Track the returned child run ID; parent run IDs do not identify this pipeline’s source cursors.

For a failed run, inspect its node error and the matching cursor's `error_message`, then run the same pipeline again through the backend. Do not delete checkpoints to retry. The source registry records the successful child run ID and per-feed coverage, and counts fetched observations once per run. Reapplying that run does not increment the counter again. The source adapter also accepts authenticated dry runs; `kind` selects one of `listings`, `venues`, `organizers`, or `events`. Requests require the internal invocation secret, service role, or an authenticated admin.

Validation:

```sh
deno test --allow-read --node-modules-dir=none supabase/functions/_shared/queer-connect.test.ts
deno check --node-modules-dir=none supabase/functions/source-queer-connect/index.ts
```

`supabase/tests/queer_connect_weekly_sync.sql` is a rollback-only integration check covering permissions, pagination checkpoints, leases, failure resume, duplicate avoidance, review gating, adoption of approved identities, source date changes, and preservation of reviewed profiles and manually corrected dates.
