# Coalesce back-to-top scroll checks

The search-results back-to-top button previously read scroll position and called
its React setter on every native scroll event. It now schedules at most one
animation-frame callback, sampling the latest position immediately before the
next paint. Its initial mounted check remains immediate for restored scroll
positions. Cleanup removes the passive listener and cancels any pending frame.

The 600px visibility boundary, portal, placement, label, and click behavior remain
unchanged. An undefined frame sentinel also correctly handles request ID zero.

## Comparison and verification

A private React/Vitest fixture compared saved previous source with the updated
component. It dispatched 100 scroll events before flushing a controlled animation
frame and asserted that both versions showed the button at the final position.

| Per 100-event burst, excluding mount | Before | After |
| ------------------------------------ | -----: | ----: |
| Scroll-position reads                |    100 |     1 |
| Scheduled animation frames           |      0 |     1 |

This measures position reads, not React render counts or browser frame timings.

- Seven focused tests passed: restored positions at 0/600/601px, click behavior,
  burst coalescing, latest-position sampling over multiple frames, and cleanup
  with a pending frame whose ID is zero.
- Ten existing search, feedback, and responsive-hook tests passed (17 total).
- Incremental application typecheck: zero errors. Targeted ESLint passed.
- Production build and bundle-shape gate passed: 629 JavaScript chunks; initial
  closure remains 35 chunks / 1603 KB raw / 489 KB gzip.

The preservation snapshot, previous source, comparison fixture, measurements,
and validation logs remain outside the repository in
`/Users/tobiasmaeder/queer-guide-archive/2026-11-29-cleanup/back-to-top-scroll/`.
The regenerable build output was removed after validation to avoid accumulating
another copy; its build log and verified bundle summary are retained.
