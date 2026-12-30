# Theme provider storage and observer cleanup

The root theme provider previously read `localStorage` without a guard during
initial rendering. Blocked storage could therefore prevent the app from mounting;
a failed write also interrupted theme changes. Arbitrary stored strings were
accepted as themes and added to the document's class list.

Storage reads now validate light/dark/system and fall back to the configured
default on invalid data or access failures. Writes are best-effort; the current
session's theme still changes when persistence is unavailable. The public theme
API, configured storage key, root classes, and browser chrome colors are retained.
The setter stays stable across theme changes.

The provider now uses the existing shared media-query store only while following
the system. Explicit light/dark choices do not allocate an OS query or listener.
Switching back to system reads the current preference, including changes made
while the listener was detached. Final unmount releases the listener.

## Measurement

A private React/Vitest fixture compared saved previous source with the updated
provider. Each native matchMedia call returned a distinct live object. One mounted
provider, without StrictMode replay, produced these resource counts:

| Mode           | Query objects before / after | Listeners before / after |
| -------------- | ---------------------------: | -----------------------: |
| Explicit light |                        2 / 0 |                    1 / 0 |
| System         |                        2 / 1 |                    1 / 1 |

Both implementations had zero listeners after unmount. This measures observer
allocation rather than page-load time; dark mode follows the same explicit-mode
branch as light.

## Verification

- 12 provider tests cover defaults, configured storage, persistence, classes and
  metadata, stable setters, invalid stored values, storage method/access failures,
  live OS changes, returning to system mode, and cleanup.
- Five existing shared media-query store tests and four theme-toggle, toast, and
  application-provider tests passed (21 tests total).
- Incremental application typecheck: zero errors. Targeted ESLint and formatting
  checks passed.
- Production build and bundle-shape gate passed: 628 JavaScript chunks; initial
  closure remains 35 chunks / 1603 KB raw / 489 KB gzip.

Comparison source, measurements, logs, and the unfinished-work snapshot are
retained outside the repository in
`/Users/tobiasmaeder/queer-guide-archive/2026-11-29-cleanup/theme-provider/`.
