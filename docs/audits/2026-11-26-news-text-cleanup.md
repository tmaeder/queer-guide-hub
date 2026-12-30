# News text cleanup — 2026-11-26

## Production result

- Scanned all 66,362 news records across bounded UUID ranges.
- Improved text in 19,069 records: 15,021 bodies, 13,806 excerpts and 70 titles (overlapping counts).
- Restored paragraph boundaries in 8,208 previously single-line bodies using HTML structure or an exactly matching publisher excerpt. No sentence rewriting or guessed paragraph placement.
- Preserved exact pre-cleanup text in 19,119 private snapshots, including records changed only to flag review.
- Flagged 1,188 records for text-hygiene review rather than guessing how to repair unfamiliar content.
- A repeat dry run over 1,385 records across eight ranges proposed zero further changes.

## Prevention

The display, RSS source and ingestion sanitizer use a shared deterministic cleaner. Known newsletter widgets, social controls, markup, encoded entities and RSS footers are removed conservatively. Standalone phrase matching replaces broad substring deletion. Headline casing and wording are retained.

Quality models retain their classification role, but source text supplies the persisted title, body and excerpt. Model rewrites cannot flatten paragraphs or change quotations. Unresolved residue blocks auto-publication. A database trigger also catches alternate writers, and the existing five-minute janitor now advances a persistent cursor through the archive.

The janitor bounds both row count and text work, snapshots before writing, applies changes atomically, and skips text edited since it was read. Large deletions and oversized records require review. Snapshot recovery only reuses an original field while its current value still matches our earlier output.

## Verification

- 82 focused Vitest tests and 106 Deno tests passed.
- Production Vite build passed.
- Typecheck ratchet passed with no new errors (755 existing errors versus baseline 794).
- Database rollback tests verified backup creation, stale-edit protection, write gating and private access.
- Security advisors reported no new warning/error for these objects; private backup/progress tables intentionally have RLS with no client policies.
- Live read-back confirmed the affected long article retained its ending after correcting an overbroad RSS-footer rule. Its full body is 22,514 characters.

One early RSS-footer rule incorrectly matched a reporting mention of the post office. The original was restored from its snapshot; the rule is now bounded and covered by regression tests. Deployment packaging and worker compute-limit issues were corrected before completing the scan. Final execution used bounded requests and retried transient failures safely.

## Release state

Production database migrations and five news Edge Functions are deployed. Deployments preserved the newer live dependencies and unrelated live fixes. The frontend fallback was subsequently deployed from an isolated production-based checkout on 2026-11-26. Release commit: 0008d4f7cde7ec01c1aa20807c65a7ebf5226747; production deployment: ae8509e4. The live build identifier and exact news/detail asset bytes were verified. All 18 production smoke checks and all 687 built asset checks passed. Source changes are preserved in PR #5800 with auto-merge enabled after required CI checks. No unrelated working-tree changes were included.


## Final merged production verification

PR [#5800](https://github.com/tmaeder/queer-guide-hub/pull/5800) merged on 2026-11-26 at 21:27:34 UTC after all 12 required checks passed. Merge commit: `36f3412840b773bcc5ccbf5291a611862fae07fa`.

The [production deployment workflow](https://github.com/tmaeder/queer-guide-hub/actions/runs/45898286194) succeeded for that exact commit. Live `build-id.txt` and browser build metadata both match it. Independent production smoke checks passed: 18 checks, zero failures; all 680 assets in the live asset manifest returned the correct CORS content types, with zero poisoned assets or stale routes. A fresh Chromium session rendered the news list and a real article ("Are You Actually Ready for Love, or Just Lonely?") without browser page errors. Checks were performed from the ZRH edge location.
