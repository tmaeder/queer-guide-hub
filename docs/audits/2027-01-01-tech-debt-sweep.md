# Tech-debt sweep — 2027-01-01

Scheduled, autonomous cleanup run, following `2026-12-25-tech-debt-sweep.md`.
Rule: delete only what is proven dead, and report what cannot be undone or what
changes behaviour. Every workspace with a lockfile was installed.

## The unused-code check was blind in `src/`

Earlier sweeps reported "0 unused files in `src/`". That result was not valid.
`src/test/__tests__/noModuleNameCollisions.test.ts` used
`import.meta.glob('/src/**/*')`, and knip reads that as an import of every file.
The test now lists the directory instead, with the same assertion plus a check
that the list is not empty. knip then reported 2 unused files, 364 more unused
exports and 329 more unused types.

knip also counts a module as used when only its own test imports it. Those were
found with a separate import graph that leaves tests out.

## Deleted

| What | Evidence |
|---|---|
| `src/theme/brandColors.ts`, `src/lib/trips/personalizedPlan.ts` | No importer. |
| `src/components/motion/` (6 components) with tests | Only its own tests and 5 stale mocks imported it. Also removed: `hoverScale` and `tapScale` in `src/lib/motion.ts`, and the eslint import ban for the folder. |
| `GeoCard`, `TriageItemRow`, `lib/qualityQueue`, `useUnifiedTags`, `lib/formatPlaceLabel`, each with its test | Only tests imported them. The pages that used them were rebuilt between October and December. |
| `_shared/gayout-venue-evidence.ts`, `_shared/wikipedia-source-evidence.ts`, with tests | Their operator scripts were deleted in #5203. |
| Hooks: `useHomeGlossaryPool`, `useVerifiedOwnedBrands`, `useObservanceEventIds`, `useOrgSpineDrift`, `useTrendingQuery`, `useFeaturedPersonalities`, `useEditorialRails`, `useRecommendedGuides` | No caller outside test mocks. |
| `useMyKinkShareLinks`, `useCreateKinkShareLink`, `useRevokeKinkShareLink` | #5463 removed the Share tab on purpose. Production holds 0 share links, so nobody loses the ability to revoke one. |
| Components: `VenueSidebar` (returned null), `ReviewGroupHeader`, `AdminRegistryRow`, `TimePopover` | No reference. |
| Constants and helpers: `USER_MENU_ITEMS`, `HUMAN_REASON_LABEL`, `getContentType`, `queueByKey`, `roleLabel`, `MILESTONE_CATEGORIES`, `LOOKING_FOR_LABELS`, `CHIP`, `CHIP_OFF`, `categories`, `categoryLabels`, 6 route geometry constants | No reference. |
| 37 types | No reference, including in their own file. |

The typecheck and eslint-disable baselines shrank with the deleted code.

## Changed

| Change | Evidence |
|---|---|
| `mobile`: `react-native-worklets` pinned to 0.14.3 and `react-native-reanimated` to 4.8.1 | The Android release build has failed on every run since 2026-12-28. #7346 moved them to 0.15.0 and 4.9.0, and the worklets C++ headers now stop the build with `Define WORKLETS_STABLE_API_TARGET`. These are the versions of the last green run (2026-12-25). Remove the pins once Expo supports worklets 0.15. |

## Assumptions

- Exports used only inside their own file keep the `export` keyword. Removing
  about 300 keywords deletes no code and would conflict with open PRs.
- No table was dropped. Supabase releases on `main` were blocked during this run
  (see below), and another migration would have joined that queue.
- `pageDesignFamilies.ts`, `singleModules.ts` and `lib/attribution.ts` are only
  imported by tests, but they are contracts those tests enforce. Kept.

## Needs a decision

- **Public venues fell from over 15,000 to about 3,370 in the sitemap on
  2026-12-30.** `directory_evidence_hold` hides venues without reviewed evidence,
  and the sitemap now follows it. 36,734 venues pass the sitemap's own filter; 31,595 of
  the hidden ones have verdict `unchecked`, so nobody has looked at them yet, and
  their pages answer 404 (measured on `/venues/mylord`). If
  the hold is meant to be this strict, lower the floor in
  `scripts/sitemap-freshness.mjs`; if not, the hold needs work. Hotels: 13 of 324
  are marked indexable, against a floor of 200.
- **`useTripRealtime` has no caller.** Places, days, notes and polls of a shared
  trip do not update live for other members. Chat and presence do. Kept.
- **`useAddCollectionItem` has no caller**, so nobody can add an item to a group
  collection. Kept.
- **The `/travel` visited filter can no longer be changed**, but a stored choice
  still applies, so a visitor who once chose "hide visited" cannot undo it.
- **Tables with no rows and no database reference, used only by UI or functions
  that never write a row:** `captcha_verifications`, `failed_login_attempts`,
  `import_validation_results`. `personality_review_queue_legacy` is referenced
  only by a rollback script.
- Still open from 12-25: `source-queer-connect`, the backup tables and
  `PATTERN_PHRASES`.

## GitHub Actions

No workflow was removed: none is redundant, and each failing one reports a real
fault.

- `deploy-supabase-functions`, `migration-guard-main`, `migration-drift-monitor`:
  merged migrations sit below the applied ceiling, and 6 applied versions have no
  file. #7846 and #7854 address this.
- `indexnow-submit` and `mobile-packs`: failing as on 12-25 (empty
  `INDEXNOW_KEY`; no R2 permission for the token).
- `e2e-nightly`: stopped by its 110-minute limit.
- `open-data-geocoding`: failed once on 01-01, after six green days.
- `pipeline-health`, `sitemap-freshness`, `lighthouse`: production monitors.
  `/sitemap-landings.xml` also returned 503 several times during this run.

## Correction after merge

`buildAroundQuery` in `supabase/functions/_shared/overpass.ts` was removed by mistake and has been restored. It has no caller, but the Supabase release guard pins that file byte for byte for the frozen `source-osm-venue` function, so the edit blocked every migration and edge function release from `main`. Files listed in `FROZEN_SOURCE_BLOBS` and `OSM_FROZEN_SOURCE_BLOBS` (`scripts/deploy-supabase-release-guard.mjs`) must not be edited, even to remove unused code. `src/lib/__tests__/frozenEdgeSources.test.ts` now fails on the pull request when one changes.
