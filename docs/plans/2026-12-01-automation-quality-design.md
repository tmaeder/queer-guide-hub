# Automation quality: invariants, measured accuracy, fix-not-close

Date: 2026-12-01. Owner decisions: optimise for **data quality first**, across **all entity types**,
and when a rule is unsure apply the **risk rule**: hide a value a reader could be misled by (dates,
location, identity, safety) and keep the old value in the log; otherwise leave it and raise a finding.

## Why

Measured over 24 h: 19,016 machine writes. ~12,600 of them closed a finding without changing data
(logo kept 6,974; event finding accepted 5,703 — one-time backlog, not churn). No rule measures its
own accuracy: Sainte-Luce-sur-Mer (former municipality) and Anthracite (ghost town) were caught only
by hand. 515 cross-country venue merges sat unseen for 7 months because nothing checked for them.

## A. Invariant checks (first)

One nightly SQL job `run_data_invariants()` over a registry table (one row per check: query, risk,
fix). Each check reports rows examined beside violations, so an empty table can't read as clean.

| Check | Today | Risk | On violation |
|---|---|---|---|
| Venue > 50 km from its city | 808 | high | Re-derive city from coordinates if a city within 25 km exists; else finding |
| Event ended (end date, else start) but still active | 0 (the 1,404 first counted were running multi-day events) | high | Mark completed; dates untouched |
| One city cover on several cities | 53 | low | Flag the image; refill replaces it |
| Venue merged into another country's venue | 0 | high | Finding; never auto-merge |
| Venue country ≠ its city's country | 0 | high | Copy the city's country |
| Event ends before it starts | 0 | high | Hide end date |
| One Wikidata QID on two cities | 0 | high | Finding (namesake) |
| Merged venue points at a merged venue | 0 | low | Re-point to the terminal venue |

High risk repairs only when exactly one fix exists; otherwise hide (old value logged) or raise a
finding. Every repair goes to `admin_review_repairs` and is reversible. `check-pipeline-health.mjs`
fails when a check at 0 rises; checks with a backlog gate on growth until cleared.
Out of scope: a UI for checks; user-written checks (they are migration rows).

## B. Measured accuracy per rule

Nightly sample per rule (`admin_review_repairs.reason`): 2 % of its last 7 days, min 5, max 40.
Each sample is re-checked by a verifier the rule did not use:

1. **Re-derive from data** (SQL) — e.g. category still matches the provider tag; event end date past.
2. **Second outside source** — e.g. Wikidata re-fetch for city identity; image caption/page names the city.
3. **A person, kept small** — 3 samples per rule per week in "Needs you" as "Spot-check: was this right?",
   only for rules with no independent source.

An LLM judge is not a verifier (self-reported confidence measured unreliable twice in this repo).
Precision = Wilson lower bound over the last 50 checks; below **95 %** the rule pauses itself via its
`admin_automations` row and stays paused until a person re-enables it. Accuracy shown in the
Automation tab. Health check fails if a paused rule still writes or a rule's checks stop.
Out of scope: per-rule thresholds; back-filling checks for past decisions.

## C. Fix, don't just close

Logos (6,974 kept):
- Unverified identity (provider, site icon, aggregator, cross-site redirect; ~5,300): **hide the logo**
  (monogram shows), URL kept in the log.
- Low resolution but verified as the brand's own: keep.
- No qualified logo / site unreachable (~650): keep, as now.

Events (5,703 accepted):
- IMAGE_REUSED (2,854) and DESCRIPTION_REUSED (562): keep when the events share a series or
  organiser; otherwise hide (description refilled by the description writer).
- CATEGORY_UNRESOLVED (1,486): run existing category inference first; accept only if it finds nothing.
- NAMED_VENUE_UNLINKED (446): send to venue-link research instead of accepting.

Applies going forward and to the past 7 days' closures (re-opened and re-run, logged, reversible).
Each changed rule gets a B sample from day one. Out of scope: fetching better logos/images (refill jobs).

## Order

A → B → C. A is pure SQL, cheapest, protects every entity type at once.
