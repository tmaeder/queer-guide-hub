# Review worklist sync and venue bundles

## Worklist sync (`99991798304832`)

`refresh_admin_review_worklist()` copies open source findings into `admin_review_cases`.
It used to write all changes in one statement. That timed out three times on 2026-12-24, rolled
back each time and auto-paused, so for two days finished cases stayed listed and new ones were
missing. It now closes finished cases first, writes changed cases in chunks of 50 and stops after
100 seconds. The remainder is written by the next run (every 15 minutes).

`get_admin_review_sync_status()` returns `current`, `catching_up`, `stale` (no run for 60 minutes)
or `paused`. The review page shows it, and `check-pipeline-health.mjs` fails on the last two.

## Venue bundles (`99991798304834`)

"By venue" in the review queue (`/admin?view=places`) groups open venue findings by venue name and
city. Import source is a filter and is shown per series. Data is read live from the sources, not
from the worklist.

- Candidates are ordered by website, street address, exact name and earlier links. Distance is not
  used, because many events carry a city centroid as coordinates.
- A venue is preselected only if its website or address agrees, a second signal agrees, and no
  other candidate is as strong or a possible duplicate.
- Each event goes through `admin_review_match_event_location`, the function behind a single
  decision. It counts as linked only after the stored row is read back.
- `undo_admin_review_venue_bundle(batch_id)` restores the previous location and reopens the
  findings. Events whose venue was changed since are kept and reported.
