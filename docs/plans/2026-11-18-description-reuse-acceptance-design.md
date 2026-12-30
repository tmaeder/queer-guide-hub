# Preserve accepted recurring-description reviews

Approved by the user on 2026-11-18. Proposal: `outputs/review-queue-2026-11-16/description-reuse-scanner-design-v742.json`.

The production SQL scanner hashes the entire finding evidence. A shared description can therefore reopen when only its cluster count changes: UNCUT event `b57798ed-e492-4e5a-bf1e-1f72a1ac222e` was accepted at 11 occurrences and reopened at 12 with the same fingerprint.

Patch only the accepted-finding lookup in `api_private.run_event_quality_scan(integer,text,boolean)`. Keep the existing exact-hash rule. Additionally recognize an accepted `DESCRIPTION_REUSED` finding for the same event, exact valid text fingerprint, detector, dimension and severity when the evidence differs only in `cluster_size`. Require string fingerprints; missing or malformed fingerprints do not use this rule. This leaves new text, new events, changed evidence and all image or other checks reviewable.

Do not alter accepted review history, automatically close existing findings, change scoring or thresholds, or change authentication, advisory locks, historical artwork protections, publications or permissions. Patch the exact current production function, preserving its other safeguards. Back up its definition and ACL, guard deployment against concurrent changes, and verify parity afterward.

Use an isolated PostgreSQL regression runner with the complete production scanner and minimal fixture dependencies. Reproduce the count-only reopening before the fix; test count changes, changed text, new IDs, missing/malformed fingerprints, changed metadata/severity, unrelated image findings, exact-hash compatibility, dry runs and the authorization guard. Compare the patched definition with the backup after restoring only the approved predicate. No provider calls or live scan are needed for verification.
