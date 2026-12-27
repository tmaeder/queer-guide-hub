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

## Preventing wrong facts before review

- **Series spans** (`_shared/series-anomaly.ts`): when at least three dates of one title and venue
  each end after the next one starts, all affected dates get `E_SERIES_OVERLAPPING_SPANS` and are
  not published. It runs for every event source at staging. A limit on the number of dates was
  measured and left out, because real series reach more than 500.
- **Overwritten corrections** (`human_value_regressions`) and **moved events**
  (`event_source_date_conflicts`): reported by the nightly health check with examples. They never
  change data. The second compares with the source data of the last import, not with the live page.

## Fewer cases from the same cause (`99991798318776`–`99991798318779`)

- **Merges** close other open pairs and `DEDUP_CANDIDATE` findings that named the merged event, in the
  same transaction. A pair with a merged side is no longer queued.
- **Venue links** (`event_venue_address_link`, every 15 minutes, 200 events): same city, same name, and
  the same address or website. Distance is not used. Two candidates, a different house number or an
  earlier human decision stay in review.
- **Liveness**: `event-liveness-checker` counts a page only if it names this event on this date
  (`_shared/event-occurrence-match.ts`). A page that merely loads is stored as `unknown`, and another
  event's cancellation is ignored. `LIVENESS_STALE` opens only for events within 7 days that no source
  has listed for 14 days and that the machine has not looked at for a week.
- **Decisions** carry the `updated_at` of the record on screen and are refused if it has changed. No
  decision button works until the current record has loaded.

Regression cases: `src/lib/__tests__/reviewQueueRootCauses.test.ts`.

## Event duplicates (`99991798331438`)

- `review_default_deny` no longer closes event pairs. "The AI is not sure" is not "different events".
- `dedup_review_autoapprove` (every 15 minutes) merges a pair when `event_pair_clearly_same()` holds:
  same start time, city and place, and the same title apart from case, accents, the year, the venue's own
  name and a note in brackets on one side. Everything else needs a person.
- Pairs a person called different are never merged or offered again.
