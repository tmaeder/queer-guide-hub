# Fetch counts for inbox badges without loading rows

MobileBottomNav, HubShell, and OverviewModule read only the total unread count
from `useInboxFeed('all')`. That hook also creates an infinite feed query,
requests up to 30 rows, and flattens/sorts cached pages. None of those three
surfaces renders the rows.

They now use `useInboxUnreadCount`, which creates only the count query. The
shared internal hook retains the existing per-user query key, 15-second stale
time, zero-count failure fallback, and reference-counted realtime observer.
Full inbox consumers use that same count/live-update hook alongside their
unchanged paginated feed query. The overview loading state now follows its
count request.

## Request-count check

An isolated fixture mounts three badge consumers under one query client. The
before adapter uses the original feed hook, matching the previous callers;
the after fixture uses the count-only hook.

| Work for three badges | Before | After |
| --------------------- | -----: | ----: |
| Full feed RPCs        |      1 |     0 |
| Unread-count RPCs     |      1 |     1 |
| Realtime channels     |      1 |     1 |

The count cache is reused when an actual feed mounts. Once that feed unmounts,
message events refresh the live count without refetching its inactive cached
rows. Feed rows load when a list view opens, using its existing loading UI and
pagination. These figures describe badge-only consumers, not every request
made by the complete application shell.

## Verification

Thirteen hook tests cover the existing full-feed lifecycle plus count-only
requests, shared cache/channel ownership, live count updates with an inactive
feed, pending count loading, signed-out behavior, and the existing RPC-error
fallback. The projected hook passes these tests with unfinished inbox changes
removed. Badge, hub, notification, and messaging fixtures bring the current-tree
suite to **56 passing tests across six files**.

App typecheck reports zero diagnostics. ESLint, formatting, production build,
startup boundaries, and bundle checks pass. The initial static import closure
is 34 chunks / 1,602 KB raw / 488 KB gzip, effectively unchanged from the
preceding build. The measured improvement is avoiding unused row requests and
feed observers for count-only views.

The cleanup commit contains projected versions of mixed files. Unfinished
inbox subscription/return fields, hub UI changes, hub-page tests, and concurrent
backend rollout work are excluded and remain in the working tree. Recovery
copies, request-count controls, projected tests, and validation logs are kept
in the private sibling archive under
`queer-guide-archive/2026-11-29-cleanup/inbox-counts/`.
