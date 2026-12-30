# Share admin pins and local-storage infrastructure

Admin sidebar and command-palette pins previously used separate hook state.
Each consumer installed both a storage listener and a private custom-event
listener. A toggle wrote storage and dispatched that event from inside a React
state updater, allowing StrictMode replay to duplicate side effects and notify
other components during an updater's execution.

Pins now share an external-store snapshot. Toggle actions compute from the
latest snapshot and persist outside React updaters. All mounted consumers update
synchronously, including when storage is blocked. The private custom-event path
was removed after checking that only this hook used its event name. Public hook
signatures, storage key, pin order, and toggle semantics remain unchanged.

Extracted the storage lifecycle already used by saved searches into
`src/lib/localStorageStore.ts`; both hooks now use that helper. This centralizes
snapshot caching, same-tab notifications, cross-tab key filtering/clear handling,
unchanged-value suppression, server snapshots, and final-unmount cleanup.
The two features still have separate store instances and domain validation.

## Evidence and verification

- Before: source inspection confirmed two native storage listeners plus two
  custom-event listeners for the sidebar and palette. The new lifecycle test
  measures one storage listener, retained after partial unmount and removed on
  final unmount.
- StrictMode test: one storage write per toggle, both consumers see the result,
  and no cross-component render warnings occur.
- 27 pin/saved-search hook tests and 23 existing sidebar, command-palette,
  marketplace, and search component tests passed (50 total).
- Incremental application typecheck: zero errors. Targeted ESLint passed.
- Production build and bundle-shape gate passed: 629 JavaScript chunks; initial
  closure remains 35 chunks / 1603 KB raw / 489 KB gzip. The extracted helper
  adds one shared chunk without increasing the initial closure.

Disk-full failures initially interrupted generated typecheck/build writes. Twelve
regenerable build outputs, including this pass's output after successful checks,
were removed; source backups, logs, original unfinished work, and recovery data
were retained. Private manifests list the exact paths. Typecheck and build were
rerun successfully before this commit. No page-load timing claim is made here.

Preservation snapshots, source copies, validation logs, and cleanup manifests are
stored outside the repository in
`/Users/tobiasmaeder/queer-guide-archive/2026-11-29-cleanup/admin-pin-store/`.
