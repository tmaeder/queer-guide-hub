# Share inbox Realtime observers across consumers

The notification bell, mobile navigation, hub, and messaging surface all use
`useInboxFeed`. Previously each mounted hook created its own channel with the
same database-change bindings and its own query invalidation callback.

A reference-counted registry now shares an observer by query client and user
ID. The first consumer creates it; later consumers acquire it without adding
bindings. Releasing a consumer retains the channel while another needs it.
The final release removes the registry entry and channel. Different query
caches and different accounts remain isolated.

The channel still invalidates the same per-user feed prefix and unread-count
key, so all active feed filters refresh. Effect dependencies use the stable
user ID, avoiding reconnection for a refreshed object representing the same
account. Released observers ignore late callbacks.

Every newly created observer receives a fresh channel name. The installed
Realtime SDK reuses a channel for an existing topic, and channel removal waits
for asynchronous unsubscribe; fresh names keep an immediate remount from trying
to add callbacks to a channel that is still subscribed. The existing
[subscribe](https://supabase.com/docs/reference/javascript/subscribe) and
[removeChannel](https://supabase.com/docs/reference/javascript/removechannel)
APIs remain in use, with the current SDK implementation and changelog checked.

## Verification

In an isolated regression check, the original working hook created **three
channels for three consumers**. The fixed hook creates **one**, keeps it through
partial unmounts, and removes it after the last unmount. One messages event
produces one pair of query invalidations while refreshing all active filters.
The tests execute mocked inbox RPC queries and verify filter/user parameters.

Eight hook tests cover query shape, group filtering, shared ownership, event
fan-out, stable identity, independent caches, account switch/sign-out, and effect
replay with unsubscribe still pending. The same tests pass against projected
committed source with unfinished inbox additions removed. Related notification,
mobile-navigation, and messaging tests bring current-tree coverage to **41
passing tests across five files**.

App typecheck reports zero diagnostics. ESLint, production build, startup
boundaries, and bundle checks pass. The initial import closure remains 34
chunks / 1,602 KB raw; gzip rounds from 488 KB to 489 KB with the small registry.
This optimization reduces duplicate subscription and refetch work.

Unfinished conversation-participant handling and additional hook return fields
remain outside the cleanup commit. Concurrent backend edits are also excluded.
Original/projected hook versions, regression evidence, validation logs, and
preservation hashes are retained in the private sibling archive under
`queer-guide-archive/2026-11-29-cleanup/inbox-subscriptions/`.
