# Queer Connect weekly backend sync

Approved by the user on 18 November 2026: implement this design in queer.guide's existing backend pipeline builder, run weekly on Mondays, resume failed collection, match stable source IDs, preserve reviewed fields, and retain new or uncertain profiles for review.

## Architecture

Use a native pipeline definition with source nodes for directory listings, calendar venues, calendar organizers and event occurrences, followed by validation and source-scoped application. A separate scheduled importer was considered; the native pipeline keeps execution and failures visible in the existing backend.

The scheduler of record is `admin_automations`, synchronized to `pg_cron`; the pipeline's schedule field is informational. Run each Monday at 03:00 UTC (04:00 Zurich in winter, 05:00 in summer). The four public WordPress APIs require no third-party scraping credentials.

## Collection and durability

Fetch published records in pages of 50. Validate pagination totals and response shapes; never silently finish after a partial response. Persist each successful page and its next-page cursor atomically. Retry transient upstream failures with bounded backoff, and resume an interrupted scan from its last committed page. Prevent overlapping collectors from moving the same cursor.

Retain the latest raw source record and a stable content hash. Native namespaces remain `listing:`, `venue:`, `organizer:` and `event:` so the existing import and its canonical merges remain authoritative. A completed repeat with unchanged content must create no staging rows or entity edits. Source disappearance does not automatically delete or unpublish content.

## Data quality and application

Resolve existing identities from source mappings, following canonical duplicate redirects. Never match a person by name alone. Preserve editorial review, publication state, intentional empty fields, rejected websites, descriptions and biographies. Existing unreviewed records may receive strictly missing contact data; dated event occurrences may receive validated source changes without expanding recurrence rules.

New or ambiguous identities go to ingestion review rather than automatic publication. Artist-directory entries require person-versus-organization review. Virtual, city and TBA references remain nonphysical references. Ignore default coordinates on addressless or hidden locations. Keep reviewed URL exclusions so a later sync cannot restore hijacked domains.

## Verification

Test pagination, retry/resume, stable hashes, URL handling, time ranges, nonphysical references, source-ID matching, editorial preservation and idempotent repeat runs. Validate SQL functions in a rollback transaction before installing the migration. Deploy only the new source function, run the pipeline to completion, verify a second unchanged run, and confirm all 70 newly published individuals and 246 organizations retain their reviewed content and states.
