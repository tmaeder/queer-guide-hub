# Load notification and audio views when used

The notification bell and audio provider live in the application shell. They
previously imported their complete views at startup, including for visitors
who never opened notifications or played an episode.

The bell now lazy-loads SignalPanel when its menu content opens. Its existing
alerts query, badge count, accessible trigger, and menu behavior remain eager.
A localized loading status occupies the open panel while its code loads.
Reopening uses the already-loaded module.

The audio provider keeps its single audio element and playback controller
eager. Calling play still invokes the native media method synchronously in the
user's click handler. Only the mini-bar view is deferred until a track exists.
Playback and position persist through page changes; stopping removes the view
and leaves the reusable audio element mounted. Both views use the existing
chunk retry mechanism.

The startup build check now prohibits both view modules in the entry's static
import graph. Its source-module policy is an explicit path list, checked before
minification and source-map removal. Independent fixtures verify that static
imports fail and dynamic imports remain allowed.

## Local build comparison

| Initial static imports |   Before |    After |
| ---------------------- | -------: | -------: |
| Chunks                 |       34 |       34 |
| Raw JavaScript         | 1,611 KB | 1,602 KB |
| Gzip JavaScript        |   491 KB |   488 KB |

The comparison uses consecutive local production builds with the same frontend
working tree, dependencies, and build settings except for this change. Figures
are rounded KB reported by the existing bundle shape check. This measures the
startup dependency graph, not deployed page latency.

Validation covers immediate notification badges, first open, close/reopen,
synchronous audio start, playback position, a stable audio element across page
changes, and stopping playback. Existing SignalPanel tests, zero-error app
typecheck, ESLint, production build, and bundle gates pass. Build fixtures also
run against the projected Vite config with unfinished asset-versioning changes
removed.

The cleanup commit excludes unfinished panel changes, Vite asset-versioning
work, and concurrently edited database migrations. Raw logs, preservation
hashes, and projected config checks are retained in the private sibling archive
under `queer-guide-archive/2026-11-29-cleanup/deferred-chrome/`.
