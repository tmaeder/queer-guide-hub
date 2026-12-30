# Event and festival duplicate cleanup

Approved by the user's “continue” on 2026-11-27 after the proposed festival-aware approach.

Recognize festival aliases and overlapping editions in the same city. Consolidate the supplied Beyond Darklands / Darklands Antwerp Fetish Festival / Darklands Antwerp After Parties listings into the canonical festival, preserving useful details and source provenance through existing reversible merges. Incoming matching and retroactive cleanup must use the same identity rules. Different years, cities, and independently named programme events must remain separate.

Apply to all events and festivals, as clarified by the user. Use significant title tokens and aliases from previously merged records, rather than a hardcoded festival list. Permit shorter multi-day overview listings contained within the main festival's dates. Token subsets go to review unless a known alias gives an exact identity. An alias may abbreviate the main title but cannot introduce an independently named programme event. Keep event/showtime and programme safeguards. Prefer the main festival as keeper; retain its full date range and reuse audited merge infrastructure.

Validate real SQL matching behavior, incoming engine decisions, idempotence, and merge provenance. The general alternative of broad title similarity was rejected because it risks swallowing standalone parties.

## Implementation and verification

The shared SQL identity rules now serve both import paths (`pipeline-deduplicate` and `source-lavenderatlas`) and the existing nightly sweep. Significant name tokens and safe aliases work for any event or festival. Multi-day date containment is handled separately from individual showtimes. Ambiguous matches remain review-only, including after semantic confirmation. Existing rejection history, programme safeguards, audited field transfers, source reparenting, redirects, and merge caps remain in place. A private cache refreshes name keys whenever an event title, city, or country changes.

Deployed database migrations and import functions on 2026-11-27. The first full sweep merged 57 records and queued 120 review candidates, with no merge errors. Four stale pairs from groups of three were correctly treated as already merged. The repeat dry run reported zero remaining automatic merges and no errors.

The three reported 2027 Darklands listings now resolve to Beyond Darklands (`faa4d308-68b2-4986-95fa-404798c22492`), preserving 16–22 February. Event count stayed at 84,995, source count at 84,597, and event merge audit count increased from 3,124 to 3,181. No records were deleted.

Validation: 33 Vitest assertions passed, SQL regressions passed locally and on the live database inside a rolled-back transaction, targeted TypeScript and lint checks passed, and 15 existing engine tests plus the new festival guard cases passed against the patched production bundle. Both deployed edge functions pass unauthenticated-request checks with HTTP 401. The name-key cache reduced the full-directory identity candidate query to approximately 7.5 seconds in the measured production run.

## Autonomous review completion

The user authorized completing all remaining review work and production E2E testing. All 255 open event-review entries were adjudicated: 136 further merges, 91 decisions to keep records separate, and 28 pairs resolved by those merges. Auditing the initial pass found two incorrect merges of ordinary multi-day listings (training schedules and venue offers); both were reversed with source reparenting restored. Added festival-evidence requirements, legacy candidate conflict vetoes, and programme-link safeguards, and repaired the confirmed Brighton and Nashville hierarchy mistakes.

The final production sweep reports no proposed merges or reviews; the open event-review queue is empty. Event and source row counts are unchanged. All 14 focused production E2E checks and 36 unit/regression checks passed. The detailed outcome and evidence are recorded in `outputs/event-festival-review-2026-11-27/REPORT.md`.
