# Remove retired UI utilities

Reference checks across application source, tests, scripts, entry points, and
other local packages found three utilities with no production callers:

- `ClampedProse`: referenced only by its own test. Active country-page prose
  uses `splitProseParagraphs` directly.
- `useScrollDirection`: referenced by its own test and a stale navigation-test
  mock. MobileBottomNav explicitly documents that the dock never scrolls away;
  its production code no longer calls the hook.
- `useThrottle`: exported alongside `useDebounce`, but called only by its own
  tests. Production search and filter callers use `useDebounce`.

Removed the two unused implementation files (119 lines), the throttle export
(14 lines), their eight retired component/hook test cases, and the obsolete mock.
The three active prose-splitting tests were moved from the removed component's
test file into `src/lib/__tests__/prose.test.ts`. All three debounce tests remain.
No production behavior or dependency configuration changed. Git history retains
the removed implementations if a future feature needs a reviewed replacement.

## Verification

- 22 tests passed for active prose splitting, debounce behavior, and mobile
  navigation.
- 42 existing search, suggestion, alias-search, event-filter, and country-page
  tests passed (64 total).
- Incremental application typecheck: zero errors. Targeted ESLint, formatting,
  and staged secret checks passed.
- Production build and bundle-shape gate passed: 628 JavaScript chunks; initial
  closure remains 35 chunks / 1603 KB raw / 489 KB gzip.

These utilities were already absent from the production import graph, so this
pass reduces source and test maintenance rather than claiming a page-load gain.
The private preservation snapshot, removed source copies, and validation logs are
stored outside the repository in
`/Users/tobiasmaeder/queer-guide-archive/2026-11-29-cleanup/retired-ui/`.
