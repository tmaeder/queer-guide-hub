# Review queue loading

The production `/admin` worklist had a confirmed PostgREST statement timeout in
`get_admin_review_work_summary()` on 2026-11-29 at 11:13 UTC. It scans roughly
17,600 active cases backed by a 230 MB case table. The old landing RPC repeated
the summary scan and materialized full case payloads before pagination. Source
visibility estimates could also select thousands of random research-job probes.

The production fix:

- Computes stage counts and the filtered page from one authorized projection.
- Hydrates full case data only after limiting the page IDs.
- Uses stored generated count, queue, staging ID, risk and confidence columns.
  Every case writer updates these automatically; there is no refresh schedule.
- Adds a partial covering index over active cases and uses request-specific
  query plans, discouraging nested loops on these aggregate read entry points.
- Preserves the live staging predicate, source authorization, risk gates and
  response shape. Review decisions and publication behavior are unchanged.

## Verification

The final SQL test compares the complete JSON responses against the original
worklist query in one repeatable-read snapshot: eight filter/sort/page variants
for each of admin, moderator and editor (24 comparisons), plus a non-staff
rejection and generated-column consistency. The transaction rolls back.

Before: the landing RPC measured 3,362 ms with a generic-plan caller (353,197
shared buffer hits). The first query rewrite measured 973 ms (75,641 hits).
After all changes: a staff-role landing request measured 670 ms and returned
50 items; the independent sidebar summary measured 1,370 ms. Production load
varied during these checks, so these are observations, not latency guarantees.
The final query parity test passed. Browser verification confirmed refresh and
page 1 → page 2 → page 1 on the authenticated production admin page.

All migration files match their exact applied versions in production history.
The column rewrite and view replacement were applied in separate transactions
to avoid taking table and view locks in the opposite order to active readers.
The recorded SQL retains the lock timeouts used during application.

## Rollback

Restore the previous definitions of the two `api_private` read functions and the
worklist view from migration history if necessary. The generated columns and
covering index can remain while investigating; they do not alter review state.
Do not rename or edit the applied migration files.
