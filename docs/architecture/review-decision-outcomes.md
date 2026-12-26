# Review decisions that are neither "approve" nor "reject"

Some review cases had no true answer: approving claimed a check that never happened, rejecting threw
the finding away. Four decisions store what is actually known. Migration `99991798306836`, RPCs
`decide_admin_review_outcome` and `undo_admin_review_outcome` (admins only).

| Decision | Where | What is stored | Comes back when |
| --- | --- | --- | --- |
| No fixed venue (changes, several, not announced) | Venue question of an event; "By venue" for many events | The `NAMED_VENUE_UNLINKED` finding is accepted with the reason | The source, venue name or city changes |
| Date not confirmed | `LIVENESS_STALE` | `date_status = projected`; readers see "Expected" and the month. `last_verified_at` stays untouched | The start changes, or 30 days before it |
| Not a city | Geography review of a city | `city_place_audit.status = reference_only`, out of search engines; linked records stay | Name, position or country changes |
| Image rights missing | Cover photo proposed from a website | Proposal rejected, stored copy flagged `rights_missing` | The website address changes |

Rules:

- **The decision must hold.** `find_event_venue_candidates`, `event_quality_findings` and the two
  photo finders read it, so nightly jobs neither overwrite it nor queue the case again. The four
  functions are patched from their live definition with an anchor that must occur exactly once.
- **Each decision names the record version it was made on.** A record changed since is refused.
- **Refusals:** an event that starts within 30 days needs a real check. A capital, or a place whose
  country does not match its position, cannot be "not a city". A Commons photo states a licence, so
  "rights missing" does not apply; reject it instead.
- **Undo** restores the previous state from `api_private.review_outcome_actions` and reopens the
  case. If a source confirmed or changed the record since, undo leaves it alone and says so.

# Corrections by a person

`zzzy_human_field_edit` (migration `99991798306901`) runs on direct table writes by a signed-in
account, so it covers the inline editor and the CMS editor alike. In the same statement as the edit it
drops the machine translations of a changed name, title or description, and records in
`field_provenance` that a person set the value. Jobs (`service_role`) and `SECURITY DEFINER`
functions are not affected; they record their own source.
