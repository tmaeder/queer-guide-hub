# Isolate breadcrumb publishers from trail updates

`useBreadcrumbs` only needs the provider's stable setter, but previously read a
context containing both the setter and current trail. Publishing from the page's
effect changed that context, causing a second render of the publishing page.
This affected shared entity layouts and detail pages that publish breadcrumbs.

The provider now exposes separate private contexts for reading the trail and
publishing it. Existing public hooks and component signatures remain unchanged.
Readers still update with the trail; publishers no longer subscribe to that state.
This also removes the memoized wrapper object previously required by the combined
context. Label/href updates, route fallback, unmount cleanup, and provider-free
no-op behavior are preserved.

## Measurement

A private React/Vitest fixture compared the previous source with the updated
provider using a memoized publishing page and a separate breadcrumb reader. It
asserted the displayed trail after initial publication and after a label change.
Without StrictMode effect replay, page render counts were:

| Publishing page               | Before | After |
| ----------------------------- | -----: | ----: |
| Mount and initial publication |      2 |     1 |
| Label change and publication  |      2 |     1 |

These counts show the removed context-driven render, not a claim about total
page latency. Normal parent-driven renders and components that read the trail
still render as needed.

## Verification

- Six new context tests cover publisher render isolation, label/href changes,
  cleanup on unmount, null/undefined fallback, provider-free use, and StrictMode.
- 23 existing breadcrumb-bar and entity-layout tests passed.
- Incremental application typecheck: zero errors. Targeted ESLint and formatting
  checks passed.
- Production build and bundle-shape gate passed: 628 JavaScript chunks; initial
  closure remains 35 chunks / 1603 KB raw / 489 KB gzip.

Source comparisons, measurements, verification logs, and the unfinished-work
snapshot are retained outside the repository in
`/Users/tobiasmaeder/queer-guide-archive/2026-11-29-cleanup/breadcrumb-context/`.
