# Make accessibility preferences resilient and skip redundant work

The global accessibility provider read and wrote localStorage without handling
failures. Corrupt JSON or blocked storage could prevent the application from
mounting or applying settings. Partial/untyped stored values could also create
invalid root classes. Font cleanup used a word-only regular expression, leaving
`-large` behind when switching away from `font-size-extra-large`.

The provider now validates its five settings, retains valid saved fields, and
uses existing defaults for missing/invalid fields. Persistence failures are
contained so settings still apply during the session. Font changes update only
the four owned font classes, preserving unrelated root classes. Boolean flags
use conditional class toggles.

Unchanged updates return the existing state, and resetting already-default
values does the same. Stable callbacks and a memoized context value prevent an
unrelated provider render from notifying consumers unnecessarily. The settings
API, storage key, default values, and control labels remain unchanged.

## Work-count comparison

The same isolated fixtures were run against the original and fixed providers.

| Observed work                                                    | Before | After |
| ---------------------------------------------------------------- | -----: | ----: |
| Storage writes for one unchanged setting                         |      1 |     0 |
| Root-class attribute mutations for that update                   |      6 |     0 |
| Memoized consumer renders across initial mount + parent rerender |      2 |     1 |

These are deterministic jsdom work counts. Browser latency was not measured.
A real boolean change still updates its affected root class, and actual control
interactions verify state propagation and persistence.

## Verification

Original-provider fixtures reproduce malformed preference failures and the font
class bug. The fixed provider passes all hook fixtures, including blocked
storage reads/writes, partial data, unchanged updates, default resets, class
ownership, and context stability. The controls test now uses the real provider,
replacing a stale mock with unrelated snake-case fields; it covers all four
switches, saved values, reset, and extra-large-to-medium selection.

**24 tests pass across three files**, including application-provider composition.
App typecheck reports zero diagnostics; ESLint, formatting, the production build,
startup boundaries, and bundle checks pass. Initial imports remain 34 chunks /
1,602 KB raw; gzip rounds from 488 KB to 489 KB with validation/memoization logic.

Unfinished work and concurrent backend edits are excluded from the commit.
Original source, failure evidence, work-count fixtures, validation logs, and
preservation hashes are retained in the private sibling archive under
`queer-guide-archive/2026-11-29-cleanup/accessibility-provider/`.
