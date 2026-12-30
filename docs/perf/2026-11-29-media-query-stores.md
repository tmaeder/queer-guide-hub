# Shared responsive and reduced-motion observers

The custom `useIsMobile` and `useReducedMotion` hooks now share one native
`MediaQueryList` and change listener per fixed query while consumers are mounted.
The last unsubscribe releases the listener and cached object. Queries and the
server snapshot (`false`) remain unchanged. Mobile client rendering reads the
current query immediately instead of rendering desktop and correcting it in an effect.
The motion hook retains its lightweight DOM implementation without importing the
animation SDK.

## Measurements

A private Vitest/jsdom fixture mounted ten consumers per hook against the previous
and updated source, with each `matchMedia` call returning a distinct live object.
These are resource counts, not browser page-load timings.

| Ten mounted consumers                             |      Before | After |
| ------------------------------------------------- | ----------: | ----: |
| Mobile native query objects                       |          10 |     1 |
| Mobile native listeners                           |          10 |     1 |
| Mobile first consumer renders (mobile viewport)   | false, true |  true |
| Reduced-motion native query objects               |          40 |     1 |
| Reduced-motion native listeners                   |          10 |     1 |
| Native listeners after final unmount, either hook |           0 |     0 |

## Verification

- 12 store and hook tests: initial values, shared subscriptions, live changes,
  partial/final cleanup, repeated callback subscriptions, independent queries,
  server rendering, and absent browser APIs.
- 21 existing motion utility, back-to-top, and universal-search tests passed.
- Incremental application typecheck: zero errors; targeted ESLint passed.
- Production build and bundle-shape gate passed: 628 JavaScript chunks;
  initial closure 35 chunks / 1603 KB raw / 489 KB gzip. The preceding build was
  34 chunks / 1602 KB raw / 489 KB gzip; the shared helper adds a small chunk.

The fixture, logs, and unfinished-work snapshot remain outside the repository in
`/Users/tobiasmaeder/queer-guide-archive/2026-11-29-cleanup/media-query-stores/`.
