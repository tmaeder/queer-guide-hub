# Live news source structure repair — 2026-11-27

The eight articles in the live sample were repaired using exact archived feed blocks and current publisher HTML/feed structure. The current article body remains the source of wording: source evidence authorizes only exact widget deletion and whitespace boundaries, never replacing or adding prose.

All eight titles and bylines are unchanged. Eight atomic pre-repair snapshots are saved privately under `2026.11.27.source-layout.1`; concurrent-edit comparison is enforced by `news_apply_text_cleanup`. No prose additions or substitutions were found. All eight repeat passes proposed zero further changes.

| Publisher | Paragraph blocks before → after | Removed material |
| --- | --- | --- |
| Agencia Presentes | 3 → 59 | No prose removed |
| Attitude | 4 → 25 | Opening image credit and publisher app/social panel |
| Fugues | 2 → 10 | French RSS attribution footer |
| GO Magazine | 3 → 30 | No prose removed |
| LGBTQ Nation | 5 → 36 | Related-story card, image credits and newsletter sign-off |
| Outsports | 3 → 12 | Two related-story cards and newsletter sign-off |
| Queerty | 1 → 33 | Related-story card, social media URLs and embed metadata; social quotations retained; newsletter sign-off removed |
| Guardian | 44 → 38 | Breaking-news email/app/podcast promotion from body and excerpt, plus trailing topic labels |

Prevention now shares the same deterministic policy between browser display and backend sanitization. Feed HTML is inspected before flattening; related cards require structural evidence, social quotes survive metadata removal, and source paragraph recovery uses exact unambiguous matches. Quality-model decisions retain source wording. Unresolved source widget residue blocks automatic publication. The bounded five-minute janitor can recover further archived-feed boundaries without source network requests, with snapshots and stale-edit protection.

The earlier backend cleanup was deployed but absent from main, allowing a later routine deployment to restore the old implementation. This release tracks the prevention code and its regression coverage.

Validation: 116 focused backend tests passed with type checking; 206 broader backend tests passed with `--no-check` (pre-existing Deno 2.8 test-mock type errors in image-check.test.ts). All five changed entrypoints type-check. 32 focused frontend tests passed; frontend lint passed; typecheck ratchet reports 593 existing errors versus baseline 596, no new errors. Live sample verification and final deployment evidence are appended after release.

## Initial production verification

Frontend release `91060fe8d7bf5a297b5735fbf521e0d61f3bbc57` deployed successfully to production Pages deployment `e33ac471`. All eight live sample URLs rendered HTTP 200 with the correct build metadata, unchanged titles and zero browser errors. Each visible body is an exact whitespace-normalized prefix of its repaired stored body, has rendered paragraph boundaries, and contains none of the identified publisher promotions, related labels, image-credit opener or raw Twitter media URLs. Desktop checks at 1440px and mobile checks at 390px on Agencia Presentes and Queerty had no horizontal overflow. Screenshots were inspected.

All 18 production smoke checks passed; all 680 live-manifest assets returned correct CORS content types, with zero poisoned assets or stale routes. The live janitor dry run returned HTTP 200. Its next scheduled pass scanned 60 rows, updated 10, and flagged five for review. The existing five-minute schedule remains active. The RSS deployment preserves the already-live podcast transcript import metadata from the concurrent podcast release.

A CI compatibility regression was corrected: source-recovery page identity matching now ignores only the known publisher suffix for comparison, without modifying stored headlines. Unknown suffixes and genuine headline subtitles remain significant. Local follow-up tests also preserve quoted newsletter links as reporting.


## Full-body footer follow-up

Six additional snapshotted updates (`2026.11.27.source-layout.2`) removed publisher sign-offs/panels and trailing topic labels beyond the bounded visible excerpts. No article prose was added or rewritten. Descriptive photo captions, quoted newsletter links, relevant campaign donation links, and closing reporting paragraphs are retained. Source metadata containing HTML is inspected too; taxonomy labels must match a multi-item trailing UI suffix before removal.

Source-worker markdown now uses the shared cleaner, preserving literal underscores and comparison characters. The archive janitor excludes podcast show notes, caps batches at 20, and budgets both article and saved-feed text. The archive sweep uses persistent per-range cursors and bounded retries for worker CPU exhaustion. Local full edge coverage reached 2,501 passing tests with one unrelated Deno 2.8 incompatibility in country-image-health.test.ts (assignment to the getter-only Deno.serve); the required CI suite is the final release gate.


## Completed archive verification

The eight disjoint UUID ranges completed with 46,881 article records scanned (podcast notes excluded), 8,733 guarded updates reported, 3,489 records detected as needing text-hygiene review, zero stale-edit skips, and 27 bounded transient/worker retries. A separate audit of private snapshots across this release reports 8,789 distinct article snapshots and 7,519 distinct articles with actual text changes: 7,514 bodies, 17 excerpts, zero titles. Snapshot totals include scheduled work and updates committed before a worker response failed, so they differ from the manual sweep response totals.

A stratified repeat dry run over 1,344 article records proposed zero further changes. Live read-back of all eight sample records exactly matched the final repaired title/body/excerpt/byline fields after the archive pass. The latest branch deployment is `ec3c208b` from source `a7b6a8533386dd344ec38f9918d6952729bafb3a`; its eight live browser checks and all 18 production smoke checks passed. Final merged deployment verification follows below.

Review flags identify uncertain residual text; they do not authorize speculative removal or rewriting. The sample is fully rechecked; this audit does not claim every flagged historical article is free of all possible publisher clutter.


## Final merged release verification — 27 November 2026

Main cleanup PR [#5808](https://github.com/tmaeder/queer-guide-hub/pull/5808) merged as `af4f614ffc06d4d7447a2eea98acd0ace8cbe6c8`; its frontend and backend deployment workflows both passed. Follow-up [#5810](https://github.com/tmaeder/queer-guide-hub/pull/5810) passed all 12 required checks and merged as `0d24a6e6cbef02acdc01818e1ea651a1579cadbd`. It keeps `repair_truncated` inputs intact until the existing source-recovery proposal validates identity and gain, uses the canonical publisher name for known headline-suffix comparison, and records the exact already-applied personality visibility migration without changing production DDL.

The final [Pages workflow](https://github.com/tmaeder/queer-guide-hub/actions/runs/45955370787) succeeded. Independent production checks confirmed that exact merge SHA in `/build-id.txt` and all eight article pages. All 18 smoke checks passed; all 680 live-manifest assets had the correct content types, with zero poisoned assets or stale routes. Browser checks returned HTTP 200 for all eight samples, with exact original titles, visible text matching the whitespace-normalized repaired content, restored paragraph boundaries, none of the identified clutter, no runtime errors, and no horizontal overflow. The two selected mobile checks also passed; the final Queerty mobile screenshot was visually inspected.

The final backend workflow deployed `pipeline-extract-fulltext` successfully as ACTIVE version 1917. Read-back of both its entrypoint and source-recovery module matched the tested release byte-for-byte. Authenticated read-only dry-run request 131384 returned HTTP 200, processed 15 items with zero failures and no content writes (`dry_run: true`; six skipped, nine already complete).

**Shared release warning:** the [backend workflow](https://github.com/tmaeder/queer-guide-hub/actions/runs/45955370839) subsequently failed its migration-history gate because a separate podcast migration, `20261127065110_podcast_transcript_verification`, was applied during this release but was absent from this merge. The news function deployment itself succeeded. The migration's work is tracked in [podcast PR #5813](https://github.com/tmaeder/queer-guide-hub/pull/5813). The user explicitly asked us to continue without pausing concurrent database deployments. We did not roll back that migration, bypass its history gate, or merge the other task's PR. The shared backend workflow cannot be described as fully green until that separate history mismatch is reconciled.

Final evidence: `/tmp/news-live-after-20261127/results.json`, screenshots in the same directory, `/tmp/news-source-final-production-smoke.log`, and `/tmp/news-source-sweep-complete-20261127.json`. The eight-row results file was parsed separately and every row asserted successful; the browser helper's process exit status alone was not used as proof.


## Migration mismatch resolved — 27 November 2026, 08:54 Zurich

The shared backend warning above is now resolved. [Podcast PR #5813](https://github.com/tmaeder/queer-guide-hub/pull/5813) merged as `a776ff233472d5b0677ecd33fedf9501f92825d9`, including the indexed podcast transcript pending queue and the concurrently applied event cleanup migration files. Main and production now have the same 2,850 non-baseline migration versions, with zero remote-only versions and zero unapplied repository versions. The recovery SQL was compared against the recorded production statements. Two event recovery files differ only by explanatory recovery comments and an empty trailing SQL statement. No production migration was reverted or marked unapplied.

This task prepared [recovery PR #5814](https://github.com/tmaeder/queer-guide-hub/pull/5814) while concurrent releases were still applying migrations. Once #5813 incorporated all of those same recoveries, #5814 was closed as redundant; its conflict was not bypassed or merged. The checks governing the unrelated concurrent PR were not overridden by this task.

The [backend deployment rerun](https://github.com/tmaeder/queer-guide-hub/actions/runs/45960410911) completed **SUCCESS** on `a776ff233472d5b0677ecd33fedf9501f92825d9`. Its migration step explicitly reported `Remote database is up to date.` and all function deployments completed. The [frontend deployment](https://github.com/tmaeder/queer-guide-hub/actions/runs/45960410840) also completed **SUCCESS** on that exact commit.

Final production verification:

- Supabase project status: `ACTIVE_HEALTHY`; post-deployment health advisor: zero findings. An earlier transient Data API health advisory cleared during the verification period.
- All 18 independent site smoke checks passed; all 681 live-manifest assets had correct content types; no poisoned assets or stale routes.
- Eight news samples passed on the exact final build: HTTP 200, original titles and wording preserved, paragraphs retained, identified clutter absent, no runtime errors, no desktop/selected-mobile horizontal overflow.
- Two live podcast episode pages passed on that build: HTTP 200, three publisher-provided episode transcript links each, no runtime errors.
- Deployed functions are ACTIVE: `pipeline-podcast-text` version 15, `pipeline-extract-fulltext` version 1918, and `source-rss-news` version 2032. Read-back of the podcast/news entrypoints, source recovery, RSS parsing, and shared transcript discovery matched main byte-for-byte.
- Authenticated read-only dry-runs after deployment returned HTTP 200 for podcast processing (request 132418) and news extraction (132419), both with success and no pending items or content writes. A service-role transcript queue probe completed in 8.036 ms without a timeout.

Evidence: `/tmp/backend-reconciled-deploy.log`, `/tmp/news-podcast-reconciled-smoke.log`, `/tmp/news-live-after-20261127/results.json`, and `/tmp/podcast-reconciled-live-sample.json`. Production verification covers the deployment and the live checks described here; it is not an assertion that every unrelated security advisory or historical content review flag in the application has been resolved.
