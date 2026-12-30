# Share saved searches across active surfaces

The header's SavedSearchesMenu and marketplace SavedSearchesButton used separate
hook state. Saving or removing in one did not update the other in the same tab;
a later write could overwrite the other surface's changes. Hydration also
rendered an empty list before an effect loaded storage. Writes inside React state
updaters ran twice under StrictMode.

`useSavedSearches` now exposes one external-store snapshot with stable save/remove
actions and one native storage listener while consumers are mounted. Actions
persist once, then notify every mounted consumer. Consecutive actions read the
latest shared snapshot. Storage failures retain the in-memory change for mounted
consumers; the last unmount removes the listener and the next mount reloads storage.
Server rendering uses an empty snapshot without reading browser storage.

Cross-tab clear events refresh the list, unrelated keys are ignored, and an
unchanged value retains its snapshot identity. Missing-id removes do no work.
Hydration filters malformed entries independently and applies the existing
20-search cap. The storage key, hook API, saved-search ordering, and name fallback
remain unchanged.

## Comparison

A private React/Vitest fixture loaded an existing saved search and mounted two
consumers against saved previous source and the updated hook.

| Observation                                  | Before | After |
| -------------------------------------------- | -----: | ----: |
| Initial client renders per consumer          |      2 |     1 |
| Existing data present in first render        |     no |   yes |
| Native storage listeners for two consumers   |      2 |     1 |
| Same-tab save reaches other consumer         |     no |   yes |
| Storage writes for one save under StrictMode |      2 |     1 |
| Listeners after final unmount                |      0 |     0 |

These are render/resource counts, not a page-load timing claim.

## Verification and workspace hygiene

- 19 hook tests and nine existing marketplace/search component tests passed
  (28 total), including same-tab actions, cross-tab changes/clear, malformed data,
  blocked storage, StrictMode writes, listener cleanup, remounts, and server snapshots.
- Incremental application typecheck: zero errors. Targeted ESLint and formatting
  checks passed.
- Production build and bundle-shape gate passed: 628 JavaScript chunks; initial
  closure remains 35 chunks / 1603 KB raw / 489 KB gzip.
- Removed only regenerable build outputs from 11 earlier validation passes after
  a transient disk-full error. Source backups, logs, measurements, and unfinished
  work were retained. The private manifest lists exact paths and sizes.

The preservation snapshot, comparison source, measurements, logs, and build-output
cleanup manifest are retained outside the repository in
`/Users/tobiasmaeder/queer-guide-archive/2026-11-29-cleanup/saved-search-store/`.
