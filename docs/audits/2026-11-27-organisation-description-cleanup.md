# Venue and organisation description cleanup — 2026-11-27

Deployed `organisation-description-cleanup` to the linked production project.
Three migrations create the private queue/backups/cache, bound preview lookups,
and register recurring formatting and editorial workers with admin kill switches.
Both scheduled jobs have completed successful dispatches. Unauthenticated POSTs
return 401; the worker authenticates internal/admin requests before data access.

The initial corpus contains 42,714 descriptions: 21,459 venue locations and
21,255 organisations, excluding duplicates and archived records. Organisation
editorial long text and hooks are currently empty; future writes are covered.
Initial scan found 1,007 formatting candidates and 1,782 editorial candidates.
An additional observed importer template affected 6,248 descriptions, with overlap
with formatting candidates. Exact Out x Out/Pride Places category/location
sentences now use plain prose, preserving category facts and removing adjacent
identical location components. A broader observed-hype signal subsequently
identified another 1,536 editorial candidates.

At the verification snapshot, 7,189 distinct description fields had changed with
private pre-edit backups. There were 39,412 completed queue entries, 3,299 queued
for English editorial processing and three held for review. Sixteen exact source
edits had passed separate strong-model verification. All three held edits were
visible in the existing general review inbox. These counts change as workers run;
completed queue entries include descriptions that needed no edits.

The formatting pass drained completely. A full-corpus rescan found zero remaining
formatting changes and zero cleaner idempotence failures. Editorial processing
continues every two minutes with one new edit/verification pair per invocation
and exact verified-copy reuse. A 1,000-call-unit daily budget (two units per new
edit) defers excess work without consuming provider retries. Formatting/import
boilerplate cleanup runs every minute and receives future inserts and edits.
Language detection is heuristic; it routes candidates and is not a guarantee that
every non-English fragment is identified. This is text editing, not independent
verification of every factual claim in imported source descriptions.

Validation: the combined organisation/event/news cleanup suites passed 65 tests;
the organisation-specific suite passed six tests. Rollback-only production SQL
integration checks passed for both source tables and all three organisation text
fields, including backups, lease/source concurrency, retries/budget deferral,
review visibility, cache isolation and service-only permissions. Application
ratchet typecheck passed with no new errors (755 existing, baseline 794). Security
advisors reported only informational RLS-with-no-policy entries for the new
private service-only tables; no new security warnings concern these functions.

Worker policy version: 2026.11.27.3. See the function README for operation and
conditional rollback, which preserves later editor changes. The existing base
translation invalidation trigger continues to clear stale translated prose.

Local audit/progress evidence is under
`/Users/tobiasmaeder/queer-guide-hub/outputs/organisation-description-cleanup-2026-11-27/`.

## Continued pass

The user's next “continue” authorized another bounded editorial run. Translation
candidates were prioritised and exact organisation/venue copies grouped for
verified reuse. The worker consumed the existing 1,000-unit daily budget without
raising its cap. At the final snapshot there were 7,752 distinct improved fields,
39,992 completed jobs, 2,710 editorial jobs and 12 held description edits. The
original three description holds were resolved. Original text remains backed up.

Source review found a factual category error: Source of Light at the matching
Chicago address/phone is a lighting retailer in Artemide's store locator, not
an LGBTQ+ bar. Its linked organisation and venue descriptions were corrected;
the venue category became shop. Current operation and the original basis for
LGBTQ+ relevance remain separately flagged for review. Bar Internazionale and
Tolhuistuin received concise descriptions supported by their official sites,
applied to both organisation and location records. Evidence and guarded,
transactional SQL are in supabase/ops/organisation-description-held-repairs-2026-11-27.*.
The repair was first tested in a rollback-only transaction, then applied with
source/website/category comparisons and full private pre-edit snapshots.

- Bar Internazionale: https://bar-internazionale.de/
- Source of Light: https://www.artemide.net/en/store-locator/
- Supporting historical article: https://www.chicagomag.com/chicago-magazine/august-2013/best-lighting-stores/
- Tolhuistuin: https://tolhuistuin.nl/over-ons
- THT restaurant: https://tolhuistuin.nl/en/eat-drink

Firecrawl's connected account had insufficient credits; official-site checks
continued using the web tool. No credits were purchased or plan changes made.

Policy 2026.11.27.4 adds explicit protected-number/contact checklists and source
time/ordinal examples to the editor instructions. Language heuristics no longer
veto non-Latin proper names after mechanical validation; the separate strong
verifier must still approve English prose, faithfulness and practical details.
The same numeric/contact checks remain enforced. The combined regression suites
passed 69 tests. Exact version-3 cache entries were explicitly copied to version
4 because the verifier and fact-preservation contracts are unchanged; every
reuse still passes current mechanical checks. Thirty-seven numeric/proper-name
false-hold candidates were scheduled for one retry under the improved policy
after the daily budget resets. Other uncertain descriptions stay held.

## Bounded catch-up continuation

A further user “continue” prompted inspection of the self-configured daily cap.
The first 960 logged Cloudflare calls cost an estimated $0.22061, with known
prices for every call. Current official model pricing matched the stored
$0.293/million input and $2.253/million output rates. The 1,000-unit ceiling was
an implementation default, not a user-imposed budget. To finish the existing
backlog, the controller grants one small concurrent wave at a time, restores the
1,000-unit default between waves and in finally, checks cumulative logged
cost against a $3 guard, and refuses more than 6,500 total daily call units.
Only existing editorial jobs and a bounded retry of old holds are processed.
No external account upgrades, purchases or billing-plan changes were made.

The Oasis Sauna Montreal held record contained a mistaken Egyptian Saint
Catherine geocode. Quebec's government cinema-premises register and Village
Montreal agree on 1390 Sainte-Catherine East in Montreal. The description, city,
country, state, postcode and timezone were repaired in both the organisation and
venue. Coordinates were copied from the already existing same-address Sauna
Oasis venue, with the reference recorded. Original full rows were captured in
private backups. The guarded repair passed first in a rollback-only transaction;
a post-write query confirmed that both records agree. The two venue identities
remain separate and are flagged as a duplicate candidate for review.

- Government source: https://repertoire.cinema.mcc.gouv.qc.ca/organization/9344-9759-quebec-inc-23577/sauna-oasis-23577/
- Local business association: https://www.villagemontreal.ca/en/commerce/sauna-loasis
- Coordinate reference venue: 8ffb2157-eb58-4305-a39d-e899cf362d78
- Guarded repair: supabase/ops/organisation-description-oasis-location-repair-2026-11-27.sql

## Final catch-up result

The existing backlog is fully processed: 42,607 queue entries are complete and
107 description records (65 distinct entity names) are held for source/editorial
review. There are no pending, editorial or working jobs. In total, 10,363 distinct
description fields changed with private originals retained. The 1,000-unit normal
daily cap is restored. All cleanup inference today logged an estimated $0.96393
across 4,160 calls, with no unknown prices. The catch-up guard was not approached;
4,258 reserved units include attempts where validation skipped the second call.
No model-cost ceiling or source fact checks were bypassed.

A text-level audit, rather than queue counts alone, caught remaining “in the
heart of” and “nestled in” wording. Policy 2026.11.27.5 adds narrow name-protected
neutral replacements, applied to 1,454 source records (1,354 through the manual
formatting runner plus 100 through the registered worker). It also normalizes
model output before verification. A subsequent audit caught 26 completed records
with other generic promotional residue. Policy 2026.11.27.6 adds an explicit
name-aware promotional-output check and concrete editing examples; all 26
residual records were repaired in a bounded follow-up. Ordinary source facts,
protected names, number/contact checks and the independent verifier remain in
place. The combined cleanup regression suites passed 80 tests.

The final full-corpus scan covers all 42,714 nonempty canonical descriptions:
zero mechanical changes remain and the cleaner has zero idempotence failures.
Its 118 heuristic editorial flags comprise the 107 held records and 11 completed
English descriptions containing original native-script proper names (for
example Japanese venue names, Cyrillic city names and Taiwanese organisation
aliases). Those 11 were inspected directly; they are not untranslated prose.
No remaining completed records contain the detected generic promotional phrases
outside their proper names. The audit is not an independent fact-check of every
claim in every imported description.

Evidence files:
- outputs/organisation-description-cleanup-2026-11-27/final-snapshot.json
- outputs/organisation-description-cleanup-2026-11-27/final-held-review.json
- outputs/organisation-description-cleanup-2026-11-27/latest-audit.json
- outputs/organisation-description-cleanup-2026-11-27/catchup-invocations.jsonl

The catch-up controller used small, bounded concurrent waves, restored the
normal caller cap between waves and on exit, checked cumulative known cost,
and kept the 6,500-unit absolute ceiling. Transient fetch failures were recovered
through existing source comparisons and leases; no working jobs remain.
