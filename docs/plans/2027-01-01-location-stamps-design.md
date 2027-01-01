# Location stamps: checked basic data survives imports

Approved 2027-01-01.

## Problem

Nothing tells an import or a repair job that a person has checked a location. The import
commit mostly fills empty fields, but about 38 database functions write venue basics
(pin, city, website, category, closure), and a field checked as empty gets refilled.
`venues.verified` is one flag per row, mostly without a record of who checked what.

## Rules

1. A stamp covers a field group: identity, place, contact, status. Opening hours come later.
2. An empty field is a checked value.
3. Only people stamp. Agents may collect evidence.
4. Later phases: a stamped value changes only through "correct and stamp again", also in the
   CMS. A differing source becomes a hint (keep or accept), and a rejected value from the
   same source does not come back.
5. Closure hints keep the status but move the case up.
6. Merging keeps the stamped location. If both are stamped, a person decides.
7. Owners edit website, phone and email directly, and request name and address changes.
8. High-risk rules stand above stamps. Gated locations store city and country only.
9. A stamp is due for re-checking after 12 months. Its protection does not expire.

## Phases

| Phase | State | Move on when |
|---|---|---|
| 1. Stamp, record only | `*_location_stamps_observe` | Stamping works |
| 2. Pilot: Berlin, two weeks | | No right change would have been stopped |
| 3. Lock: identity and contact, then place, then status, each switchable | | The hints get worked off |
| 4. More cities, opening hours, public "checked in January 2027" | | |

## Phase 1

- `api_private.location_stamps`, one row per venue and group. Staff use it through
  `get_location_stamp`, `save_location_stamp` and `remove_location_stamp`.
- Trigger `zzzz_location_stamp_observe` records writes that differ from a stamp in
  `api_private.location_stamp_attempts` (one row per venue, field, value and writer, with
  a counter). It never blocks. Different spelling of the same value is ignored.
- `accepted_at` marks attempts a person later stamped: the lock would have been wrong.
- CMS: "Basic data check" in each location. Report: Diagnostics > Engines > Stamped locations.

## For the lock

- It has to run before the other ~40 BEFORE triggers on `venues`, which derive city, state
  and the safety gate from the same columns; the recorder then checks the result.
- It must let a merged city and reformatted phone numbers through.
- It prevents accidents, not someone with full database access.
