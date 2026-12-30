# Dispose PWA update observers with their provider

The PWA provider registered service-worker observers and an hourly update timer
without returning React cleanup. Unmounting left polling and controller/worker
listeners alive. A registration that resolved after unmount could also attach
new observers. Update toasts outlived the provider that created them.

Registration lifecycle now lives in a small browser utility with an explicit
disposer. The provider owns that disposer and dismisses its update toast during
cleanup. The observer:

- waits until page load, and removes that listener if disposed first;
- ignores registration results that arrive after disposal;
- removes registration, controller, and installing-worker listeners;
- releases finished/redundant worker listeners and avoids observing one worker twice;
- clears its hourly timer on disposal, including repeated cleanup calls;
- keeps the browser registration installed for offline use.

An unnecessary page-unload listener was removed; the browser owns timers when
the document is destroyed. The worker URL, registration scope, hourly cadence,
explicit update action, first-claim reload exemption, and single-reload latch
remain intact. An already-installing worker is observed immediately, rather
than requiring another updatefound event.

## Verification

The production-mode provider regression test was run against both versions.
The original provider failed because **one polling timer remained after
unmount**; the fixed provider passed with **zero**. The waiting-update action
still posts `SKIP_WAITING`, and the provider dismisses its owned toast.

Focused tests cover pending page load, late registration, disposal/remount
replay, repeated worker events, controller replacement, failed registration,
and failed periodic updates. They assert one active timer during an observer's
lifetime and no polling after disposal. Existing PWA context, offline-toast,
and install-banner checks are also included.

The app typecheck reports zero diagnostics. ESLint and the production build
pass. The existing startup boundary and bundle checks pass with the same
rounded initial closure as before: **34 chunks / 1,611 KB raw / 491 KB gzip**.
This change removes orphaned background work.

Unfinished files are preserved byte for byte. Original source, before/after
regression evidence, build/test logs, and preservation hashes are kept in the
private sibling archive under
`queer-guide-archive/2026-11-29-cleanup/pwa-lifecycle/`.
