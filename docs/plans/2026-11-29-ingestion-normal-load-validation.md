# Normal-load ingestion validation

Project `xqeacpakadqfxjxjcewc`, 29 November 2026. Times are UTC; Zurich is UTC+1.

## Latest: 30 November — 32/hour validated; further tuning held

Read-only production validation at 06:38–06:47 UTC (07:38–07:47 Zurich) examined ordinary load since the retained hourly-budget change at 20:46:40 UTC on 29 November. Marketplace completed 313 successful runs: 290 non-deferred runs and 23 expected missing-evidence deferrals. The 32-claim limit was reached in every hourly window from 22:00 through 06:00 UTC. No marketplace processing failure or SQL commit timeout was observed.

Real canonical writes totalled 429: 36 inserts and 393 updates. Production integrity assertions passed: all 313 runs had matching finalization receipts and identical receipt/cohort ID sets; no cohort exceeded two records; no native result escaped its cohort; no within-run duplicate result existed; every canonical write had exactly one matching native audit. Marketplace queue errors and committed rows awaiting acknowledgment were zero. Observed worker overlap peaked at two, with maximum one per domain.

Marketplace P95 was 11.923 seconds and maximum 23.853 seconds. Classification-free, non-deferred runs had P95 3.905 seconds and maximum 9.364 seconds; runs doing classification had P95 13.809 seconds and maximum 23.853 seconds. These are ordinary production run timings, not rollback benchmarks or a synthetic throughput extrapolation.

The three unavailable products remain at stage 2, with empty source descriptions and no queue error. Across 23 retry runs, 30 record-level evidence deferrals made zero model calls. Their existing source-evidence gates and normal retry checkpoints were preserved; source text was not fabricated and no verdict or source permission was changed.

All six deployed cohort guards survived, and the marketplace bundle is byte-identical to its previous validated version, including its explicit schema prompt. The bounded marketplace SQL selector, committed migration 99991795982163, global two-worker limit and two-record limit for unclassified marketplace cohorts survived. Runtime controls remain marketplace batch two/cap 32, news batch four/cap 40, and two dispatcher wake requests. No configuration, lease, review gate, counter, migration or deployment was changed during this validation.

Further batch-size and concurrency increases are held because the shared health gate did not pass. Events had five failed runs and auto-paused at 03:58 UTC after repeated native commit timeouts. Logs show an events-row lock wait, region/city resolution work and event batch selection timeouts. One QCal input was separately rejected with `event_city_resolution_refused: ambiguous`; that geography guard remains intact. The event queue has 22 outstanding rows and six residual queue errors.

News had one backlog-commit timeout at 03:35 UTC in `news_commit_staging_batch(uuid,uuid,integer)` while selecting its batch. Three terminal rejected rows retain that error; no news work was outstanding at the snapshot. These are separate event/news failures, not marketplace failures, and do not establish that the higher marketplace limit caused them. Existing pauses and error evidence were preserved. Marketplace's higher limit remains live and validated; larger batches and additional worker overlap require recovery and healthy revalidation of those shared paths first.

Health advisor returned no findings; existing security/performance advisory categories remain present. Detailed run counts, receipts, write audits, source deferrals, guards and failure contexts are retained under `marketplaceOvernightValidation20261130` in the existing JSON evidence file.

## Previous: marketplace SQL deployed; two source descriptions recovered

SQL fix [PR #5988](https://github.com/tmaeder/queer-guide-hub/pull/5988) binds claimed IDs directly before native readiness checks and binds an optional pipeline run separately. Redundant description, website and image self-assignments are removed; gap-only transfers, review/classification gates, provenance and price history remain. Isolated PostgreSQL regressions pass, including empty/unrelated cohorts, batch limit, legacy caller, false/string-true relevance and populated editor fields.

Real full-selector comparison on the former failing two-record cohort: original warm selector 123.090 ms and 20,698 buffers; bound selector 3.426 ms and 11 buffers. Earlier colder simplified selector scanned 29,203 pending rows in 1,438.190 ms. These are selector measurements, not full worker throughput claims. Rollback-only existing-listing update took 125.576 ms, so the incident does not establish an independently slow dedup_despace function.

At 20:00:04 UTC, two empty descriptions were restored verbatim from preserved OhMyFantasy staging payloads with exact SKU matches, guarded against live DAG/queue ownership, staff decisions and nonempty descriptions. Raw and normalized descriptions were filled, donor URL/ID/hash recorded, and source-recovery events written. Riona Pink received 564 characters from SKU 670000031422; the leopard-print dress received 1,336 characters from SKU 27185101021-sale.

Ordinary queue processing at 20:00:13–20:00:16 classified both with JEV. Both were rejected as irrelevant under unchanged policy; no product publication was forced. Evidence deferrals and provider failures were zero for this cohort, both generations were acknowledged, and receipt 08b9d62b-a1f5-440f-8559-76c0b517c5c8 exists. Rejection is the real validation outcome, not a processing failure.

Three descriptions remain unavailable: Urban Greek String, BH mit Steinchen und Perlen, and Double Take. First two merchant URLs redirect to category pages; Double Take returns 404. Preserved merchant staging/source payloads, canonical records, revision history and public archive lookups did not provide matching prose. Category text, similar SKUs and other-product descriptions were not substituted. Authoritative source data was requested; unresolved rows keep normal evidence deferral.

PR #5988 merged as deeeac19815de982b2d2552b343e99373da19eed at 20:12:35 UTC after #5987's separate migration recovery reached main. Automatic Supabase deployment [46305195962](https://github.com/tmaeder/queer-guide-hub/actions/runs/46305195962) passed 2,535 Edge tests (zero failures, eight ignored) and applied committed migration 99991795982163 at 20:15:19 UTC. Matching production migration history and the deployed bounded selector were verified; no history was rewritten.

The original two Big Bud Press products then passed three production rollback canaries: actions were exactly two updates to the expected listing IDs; two measured full-function replays took 174.447 ms and 157.191 ms versus 2,980.275 ms before deployment. Caching differed between measurements; these are observed replay timings, not a sustained throughput multiplier. Full staging, listing and queue hashes matched before and after all three canaries.

After deployment, 25 ordinary marketplace and 23 news batches completed successfully with receipts; maxima were 9.752 and 7.375 seconds. One marketplace batch made a real native canonical update. Queue errors, missing receipts, out-of-cohort commits and committed rows awaiting acknowledgment were zero. Two workers overlapped; maximum one per domain. PostgreSQL logs recorded zero marketplace-commit timeouts across the observed 20:15:19–20:48:00 UTC window.

At 20:42:05 UTC, marketplace had exhausted its 30 hourly claims while more source records were pending. A guarded operational trial raised its hourly claim budget to 33, preserving batch size two, global concurrency two, one worker per domain, model budgets and unclassified cohort limit two. Claim 31 handled two real DanceSafe records in 6.565 seconds; claim 32 handled one Dapper Boi record in 2.839 seconds and updated listing 7e7573e3-2898-43e3-8a88-ec673e2bb8ab. Both receipts finalized once, all native results remained inside their cohorts, and the single native commit has exactly one audit event. Readiness checks settled the other pending inputs without forcing review gates. At 20:46:40 UTC, the retained budget was set to the observed 32 claims/hour, a 6.7% increase over 30. Configuration and validation markers are recorded in the dispatcher registry; no migration/history rewrite was involved. News remains batch four/cap 40, marketplace batch two/cap 32, and two dispatcher wake requests remain enabled.

Three original descriptions still need authoritative source text or URLs. They remain evidence-deferred with no queue error; recovery of those three is incomplete. The available two source descriptions were recovered and validated independently, and healthy ordinary traffic supported the bounded hourly-budget trial.

| Remaining product | Exact SKU | Original source | Observed response |
| --- | --- | --- | --- |
| Urban Greek - String | 800000033018 | [Merchant product](https://ohmyfantasy.com/products/urban-greek-string) | Redirects to Slips category |
| BH mit Steinchen und Perlen | 22128621251 | [Merchant product](https://ohmyfantasy.com/products/bh-mit-steinchen-und-perlen-1) | Redirects to BH category |
| Double Take set | GL2101-LXL | [Merchant product](https://ohmyfantasy.com/products/bh-mit-offenen-cups-plus-stringtanga-double-take) | HTTP 404 |

Operational rollback: restore only marketplace `max_batches_per_hour` to 30 under the ingestion claim advisory lock. Preserve counters, live leases, batch sizes, dispatcher concurrency and model budgets.


Main CI caught an existing SQL-reader test assuming every final function dollar quote has a semicolon. Test-only follow-up [#5994](https://github.com/tmaeder/queer-guide-hub/pull/5994) reads the closing function dollar quote and retains merchant resolver assertions; 17 focused merchant-resolution/human-approval tests pass. Its browser run then exposed a Vite 8.4 npm-wrapper process leak: the taxonomy preview remained alive on port 4174 and blocked the main preview. Both previews now start directly with Node and their EXIT traps kill and wait for the actual server process. Actual Vite 8.4.0 lifecycle checks and seven workflow-pin contract tests pass locally. PR #5994 merged as 13f2c496afd131cc598d43ddda998d9bdbfd13bc at 21:06:33 UTC with every required check passed. Critical paths completed 453 browser checks (20 configured skips): 54 taxonomy regressions and 299 + 87 + 10 + 3 other checks. Both changed files match main byte-for-byte. This follow-up changes no production SQL or historical migration.

Final live check at 21:08:13 UTC confirmed the deployed bounded selector, matching migration history, retained marketplace cap 32, news cap 40, batch sizes two/four and two wake requests. Both recovered descriptions still match their audited hashes and normalized values, with generation 2 acknowledged. All three unrecovered products retried naturally at 21:06–21:08: each preserved its stage-2 checkpoint, made zero model calls, finalized a deferral receipt and retained a null queue error. Queue errors, unacknowledged commits, missing receipts and out-of-cohort native results remained zero. Further recovery of those three requires authoritative original source data; it is not complete.

## Previous: post-release validation and durable cohort repair

At 18:56 UTC, production validation found all six cohort guards missing again.
The endpoints had been replaced at 15:23–15:24, and marketplace's explicit schema
prompt was also absent. Throughput settings survived: news four, marketplace two,
two wake requests, 40/30 hourly caps, one lease per domain. The bounded claim mutex,
receipt-backed finalization, bounded news selector and terminal fast path survived.
News and marketplace had auto-paused after repeated normalization failures;
events had two failures. Eight queue rows retained normalization errors.

Dispatcher was paused while the source fix was prepared in an isolated checkout
and committed for [PR #5979](https://github.com/tmaeder/queer-guide-hub/pull/5979).
The six actual endpoint handlers now have executable regression tests covering
invalid cohorts, outbound ID/table filters, scoped candidate/reconciliation RPCs,
legacy requests and the marketplace provider's explicit schema. The released
guardless normalizer fails this regression. Eight Deno tests and the existing
twelve human-approval tests pass; all six entrypoints pass Deno checking.

Live repair versions are normalize 1978, validate 1993, deduplicate 1979,
quality 1973, review 1967 and marketplace 407. All six reject an empty explicit
cohort with HTTP 400. Only the two automatically paused parents were resumed;
manual controls and producer ownership were preserved. Clean validation starts
at **19:04:52.635873 UTC**. A 19:04:54 snapshot again captured simultaneous news
and marketplace leases containing four and two real records.

The eight queue errors recovered through ordinary processing. Two event batches
processed three real records: two failed native validation and one reached native
commit. News batches of four completed successfully. Marketplace recovered two
already-committed rows, and a fresh legacy classification passed strict response
validation. One additional committed/classified record had shared a batch with
an evidence-deferred peer; a guarded retry preserved its stage-2 checkpoint and
cleared its acknowledgment without repeating native commit or classification.

Twelve read-only canaries exercised normalize/validate/dedup/review for existing
Geonames city, GayOut venue and Wikidata personality rows. All returned HTTP 200
with no selected work; full staging-row hashes were unchanged. These families
were idle, so these checks establish terminal-row protection, not fresh-load
throughput for them.

Five OhMyFantasy products have empty original descriptions. Their evidence guard
correctly deferred classification without provider calls. They remain checkpointed
for normal retry; no evidence threshold, source permission or verdict was changed.
Further throughput increases are held. Retained limits remain news four,
marketplace two, two workers and 40/30 hourly claims. Queue errors and committed
rows awaiting acknowledgment were zero after recovery. Historical failures and
the three expected evidence-deferred runs remain visible in the run ledger.

PR #5979 merged as `12cbe877364d2b97658275c90553261f524cd928` at 19:16:42.
Automatic deployment [46299981067](https://github.com/tmaeder/queer-guide-hub/actions/runs/46299981067)
succeeded, including its complete edge-function test gate. Published versions
are normalize 1979, validate 1994, deduplicate 1980, quality 1974, review 1968
and marketplace 408. Thirteen entrypoint/helper/decision comparisons match the
merged source exactly. Post-publication probes again returned six HTTP 400s for
empty cohorts, twelve HTTP 200 no-work responses for the real terminal-row
canaries, unchanged staging-row hashes, and HTTP 401 for an unauthenticated
marketplace request. No schema or migration-history writes were needed here.

At 19:26, a separate marketplace native commit timed out for two BigBudPress
records. Logs locate it in canonical UPDATE/index work (`dedup_despace`); a
rollback-only replay also exceeded a five-second budget while selecting rows.
This is not evidence that the restored cohort guards failed. Its cause remains
unestablished, so no larger limits were trialled. The worker saved checkpoint 7
and a durable completion receipt. After its normal cooldown, the original worker
resumed only commit and propagation at 19:36:55 and finished in 2.98 seconds.
Both generations were acknowledged; each staging row has exactly one native
commit event. Classification was not repeated and no cooldown or live lease was
reset to force this recovery.

At 19:38:25, the validation window contained forty successful news batches
(160 cohort selections), two event batches (three selections), and twenty-two
marketplace attempts (42 selections, including the timeout, its retry and three
evidence-deferred attempts). All attempts had completion receipts. Marketplace
made 21 legacy classifications and ten native writes. Maximum run times were
8.139 seconds news and 12.789 seconds marketplace. Cohort selections are not
unique published entities; news publication did not increase in this sample.

Final invariants: zero queue errors, committed rows awaiting acknowledgment,
duplicate commit events, commit results outside their cohort, orphan crons or
independently scheduled queue stages. Health advisors reported no findings;
security warning counts remain 3/7/20. The five empty-description products remain
correctly deferred. Recent SQL timeout variance and missing evidence mean the
window does not justify more throughput tuning; existing 4/2 batches, two-worker
ceiling and 40/30 hourly limits are retained.

The historical main CI run also detected an unrelated production migration
`20261129192358_review_search_after_scope` arriving during rollout. Its publication
was handled separately by [PR #5983](https://github.com/tmaeder/queer-guide-hub/pull/5983),
merged at 19:40:12. This task's successful deployment and targeted tests are not
a claim that every concurrently changing main CI run is green.

## Previous: claim contention repair and retained throughput trial

Deployed `99991795963369_ingestion_claim_bounded_wait` at 14:54:54 UTC.
Competing claims now wait up to one second for the existing transaction mutex,
then recheck capacity and pause controls. Previously a losing nonblocking claim
returned no work immediately. Caller lock settings are restored. Global capacity
remains two leases, with one lease per domain and existing hourly budgets.
See [PostgreSQL advisory locks](https://www.postgresql.org/docs/17/functions-admin.html#FUNCTIONS-ADVISORY-LOCKS).

The regression suite reproduces the lost wake-up using separate PostgreSQL
connections: the old function fails; the replacement allows two distinct domains
and excludes a third worker. It also checks the one-second timeout, restoration
of caller settings, and a pause committed while another claimant waits.
All **15 PostgreSQL suites and 57 TypeScript tests** pass.

The coordinated release had also replaced the six HTTP ingestion endpoints with
versions lacking their optional cohort guards, and reverted the marketplace
schema prompt. Initial real-data validation exposed this regression: normalizer
selected unrelated global rows and hit `uk_ingestion_staging_source_payload_idem`;
marketplace selected unrelated candidates and deferred for missing evidence.
These historical failures are not claim failures or healthy throughput samples.

Dispatcher was paused while the six guards were restored from the current live
bundles. Existing source/DAG invocations retain their unscoped contract. All six
bundles passed Deno checking; all six live endpoints rejected an empty explicit
cohort with HTTP 400. Restored versions: normalize **1976**, validate **1991**,
deduplicate **1977**, quality **1971**, review **1965**, marketplace **405**.
Marketplace's explicit schema prompt and strict response validation are retained;
unauthenticated access returned HTTP 401. Future deployments must preserve these
guards and the prompt repair; use the existing cohort/sensitivity patch helpers
when reconciling newer live bundles with unrelated workspace refactors.

Five receipt-backed, completed SQL-only failures were retried with the proper
scope. The retry guard required no live token, unchanged queue generation,
pending source rows with existing normalized data, and a completed failed run
containing only normalization. No active lease or source verdict was reset.
All five recovered: three news rows routed to review; two marketplace rows
committed. Original failure runs remain in history.

Clean validation starts at **15:07:07.740438 UTC**. At 15:07:08.911, a direct
database snapshot showed simultaneous news and marketplace leases, containing
three and two real records respectively. Completion receipts then confirmed
successful processing. After three healthy batches per busy domain, news batch
size increased **3 → 4** at **15:09:09.815804**. Marketplace remains at two;
news/marketplace hourly caps remain 40/30. Two wake requests and the two-worker
ceiling remain enabled. Other domains remain at their validated settings.

The first **18 consecutive clean runs / 51 cohort rows** passed with completion
receipts: nine news runs (three batches of three, six of four) and nine marketplace
runs. There were no errors, deferrals or unfinished checkpoints in this window.
Marketplace made 18 legacy classifications and eight native updates. News
publication did not increase in this sample; its native review gates remain in
force. Maximum run times were **3.737 seconds news / 8.439 seconds marketplace**.
Mean news run time per input row was 0.649 seconds at three and 0.614 at four;
this small, varying workload is not a sustained throughput benchmark.

The trial passed its final three-receipt gate per domain and was retained at
15:11:42. At 15:12:33, queue errors, unacknowledged commits, duplicate commit
events, commit results outside the claimed cohort, orphan crons and independently
scheduled queue stages were all zero. Health advisors reported no findings;
security warning counts remain 3/7/20. The read-only health query now exposes
repair/trial timestamps so earlier failures remain distinguishable from the
healthy validation window.

## Previous: news commit timeout repair

Deployed `20261129143431_news_commit_bounded_cohorts` at 14:34:31 UTC.
The optional cohort predicate previously let the planner scan unrelated news
staging rows before applying publication checks. The original selector timed out
under a five-second statement budget on the three failed, already rejected rows.
The scoped selector now binds its UUID array directly, using the existing ID
index. The same real cohort took **2.681 ms execution / 10.317 ms planning**,
with 19 shared buffers and no article scans. Unscoped selection, native commit,
review and existing-article protection remain unchanged.

The SQL worker also skips native commit/backlog work when every cohort row is
terminal. A rollback-only replay of the original three real failures returned
`terminal_cohort` for both stages and zero native rows. Rejection verdicts were
preserved. Their expired, fully acknowledged timeout diagnostics were retired,
with the original errors retained in `last_summary`; source verdicts and run
history were not rewritten. An additional real eligible-looking record and a
150-row candidate sample produced no native inserts because publication checks
excluded them. These checks establish safe exclusion, not fresh news publication.

Dispatcher was paused while existing workers drained, then an authenticated
HTTP probe returned 200 / `no_due_work` before normal dispatch resumed at
14:35:51. No schema-cache failure followed deployment.

Four normal batches per busy domain then passed. At 14:37:32, a guarded runtime
update raised `max_wake_requests` from one to two after checking each domain's
last three successful completion receipts. Three further normal batches per
domain passed at the higher setting: **14 successful runs / 35 cohort rows**
across both phases, all with completion receipts, no failures or deferrals.
Maximum post-increase times were **2.138 seconds news / 6.516 seconds marketplace**.
Marketplace made 14 normal legacy classifications and 11 native updates across
both phases. News routed 15 records to review and rejected six; no news articles
were published in this window.

Two wake requests remain enabled; the global two-lease ceiling, one lease per
domain, batches of three/two, and hourly caps of 40/30 remain intact. **Observed
worker overlap stayed at one.** Simultaneous requests sometimes lost the existing
nonblocking claim mutex and returned `no_due_work`. A staggered ordinary wake also
returned no work once the second domain exhausted its hourly allowance. Both busy
domains reached their normal hourly caps by 14:39. This trial establishes healthy
processing at the higher wake setting; it does **not** establish parallel-worker
throughput or a speedup. Do not bypass hourly/model budgets to force overlap.

At 14:39:46: zero queue errors, unacknowledged commits, duplicate commit events,
orphan crons or independently scheduled queue stages. Health advisors reported
no findings; security warning counts stayed at 3/7/20. Tests passed: **14 isolated
PostgreSQL suites and 57 TypeScript tests**. New SQL regressions cover positive
scoped commits, terminal cohorts, stale leases, human holds, existing articles,
empty scope and unscoped limits. The live migration landed before the coordinated
release hold; no further schema/history changes were made during that hold.

## Previous: marketplace sensitivity repair

Deployed `marketplace-relevance` version **402**. The legacy request previously
used pipe-separated placeholder strings for category and severity. It now gives
an explicit JSON output schema, exact enum values, numeric confidence bounds,
string-array indicators and an empty-array rule when no sensitivity is supported.
Strict response validation, high-sensitivity review routing, provider/model,
source permissions, thresholds and spending limits are unchanged. TypeSafe paths
are unchanged. Dry-run responses now expose validated legacy previews to the
existing internal/admin-authenticated caller.

The two original failed records recovered on an old-provider retry before the
deployment. Their verdicts were preserved. Validation therefore used the next
two genuine unclassified Queerlit products, Redsight and Small Town Joy. The
read-only canary made two existing Cloudflare calls, reserved against the current
800-call daily ledger, with zero validation failures. One judgment routed to
review and one to approval. The subsequent normal queue replay cleared their
old sensitivity errors without resetting leases or verdicts.

At 14:26:13, **five normal marketplace runs / ten legacy classifications** had
passed the new contract, with zero classifier failures, zero marketplace queue
errors and zero stranded commits. Tests passed: **57 TypeScript tests, 13 SQL
suites**, deployed-bundle Deno checking and ESLint. Unauthenticated calls still
returned HTTP 401. Security warning counts stayed at baseline; health advisors
reported no findings.

At that checkpoint concurrency remained **one request per wake-up**. Its health gate failed because
three news records encountered a separate native commit statement timeout.
That error and its cooldown remain visible; publication gates were preserved.
The marketplace maintenance pause was removed after deployment.

The exact deployed-entry patch is reproducible through
`scripts/lib/marketplace-sensitivity-patches.mjs`; it preserves the newer live
bundle and avoids overwriting unrelated legacy workspace changes.

## Follow-up: resilient completion and measured tuning

Worker version 2 now retries only receipt-backed finalization: five attempts,
25-second total budget, four-second request timeouts and jittered backoff.
Permanent errors, stale leases and payload mismatches are not retried. Exhausted
retries preserve the lease and stage results for recovery. Processing stages are
never repeated by this retry loop.

The database stores the completion receipt in the same transaction as the queue
acknowledgment. Duplicate calls with the same lease and payload return the saved
result; a different payload is rejected. Replaying an older receipt cannot alter
a newer generation or lease. Receipts are private and retained for seven days;
the existing recovery sweep prunes at most 1,000 expired receipts per invocation.

Validation covered two controlled schema-cache errors followed by a real receipt
replay, and a controlled lost response followed by another real replay. Both
used the actual compiled retry helper with a test transport. These were targeted
tests, not a deliberate outage of the production Data API. SQL regression tests
also verified transaction rollback when receipt insertion fails and isolation
from newer work.

The first normal marketplace batch hit an independent SQL commit timeout. Its
completion receipt and commit checkpoint were saved. A rollback-only native
commit replay completed in 528 ms. After the normal cooldown, the worker resumed
only commit and propagation, updated one existing listing, and acknowledged both
records without repeating relevance classification. Replaying the older error
receipt afterward left the recovered queue unchanged.

News then passed three receipt-backed normal batches. Its hourly claim cap rose
from 30 to 40, followed by a separate batch-size increase from two to three.
Marketplace remains at two records and 30 claims per hour, including model work.
Other domains remain at their initial limits because their queues were idle.

After both busy domains completed three consecutive healthy receipt-backed runs,
the dispatcher briefly filled two existing worker slots per wake-up. At 14:00:49,
two Queerlit records failed relevance validation with `Invalid relevance
sensitivity judgments`. Both failures were acknowledged through completion
receipts and preserved at relevance checkpoint 2 for the normal cooldown.
Extra dispatch capacity was reverted to one request per wake-up. Validated news
limits remain three records and 40 claims/hour; marketplace stays two and 30.
The global lease ceiling remains two and each domain permits only one lease.
Source, review, model-budget and canonical-write safeguards remain intact.

At 14:03:48, all **22 normal runs** since deployment had completion receipts:
20 succeeded and two recorded processing failures. The earlier SQL failure had
recovered; the relevance failure remained pending. There were zero pending
acknowledgments, zero committed-but-unacknowledged rows and zero orphan crons.
News completed 13 successful runs, including ordinary three-record cohorts;
marketplace completed seven successful runs. Their p95 durations were 8.14 and
21.13 seconds. Cohort selections include retries and are not unique entity counts.

Dispatcher tuning uses the existing registry action field `max_wake_requests`.
An unrelated idle transaction blocked an attempted table-column addition; that
attempt rolled back. Registry configuration avoided that schema change. Future
concurrency adjustments are data updates, requiring no API schema reload.

Checks: 44 TypeScript tests, 13 isolated PostgreSQL suites, and Deno checking of
the exact deployed bundle passed. Completion receipts are authoritative; the
separate pre-existing automation-run logger remains best effort and is not
blindly retried because manual run creation is not idempotent.

Worker authentication still returned HTTP 401 for an unauthenticated request.
Security warning counts remained 3/7/20. Health advisors separately flagged
`translate-i18n-batch` (10 failing requests, 100% failure across two five-minute
periods); that endpoint is outside this ingestion change. Its
[platform troubleshooting reference](https://supabase.com/docs/guides/platform/troubleshooting)
is recorded for follow-up.

Rollback tuning without changing the completion fix:

```sql
update public.admin_automations
set action=action||'{"max_wake_requests":1}'::jsonb
where slug='ingestion_queue_dispatch';
update api_private.ingestion_domain_controls
set batch_size=2,max_batches_per_hour=30 where domain='news';
```

## Initial trial decision

Do not retain the throughput scale-up. A production Data API/schema-cache fault
interrupted queue finalization during the trial. Two-record batch sizes and the
original single-request dispatcher were restored at 13:26:24. The global ceiling
remains two active/cooling-down leases, with at most one per domain and 30 claims
per hour per domain. Source DAG ownership, review gates and model budgets remain.

## Baseline and trial evidence

At 13:17, ordinary queued work since 12:57 had completed nine marketplace batches
(18 cohort rows), eight news batches (16 rows), and seven venue batches (14 rows),
all with successful worker status. Marketplace native commits updated 11 records.
Venues reached human review holds; news exercised existing quality/review gates.
Marketplace/news p95 worker durations were approximately 7.2/7.7 seconds at two
records per batch. These are different workloads, not a controlled benchmark.

City, event and personality queues were idle during this normal-load window.
Their earlier source canaries passed, but there was insufficient fresh ordinary
traffic to validate sustained load or justify raising their batch sizes.

One marketplace queue row falsely reported `unchanged_ready_row`: its dedup state
was `merge_candidate`, while the actual quality scorer accepts only `unique` or
`pending`. Readiness now uses the scorer's exact predicate. That proven false
retry was acknowledged with its prior error preserved in `last_summary`, without
changing the source record, verdicts or any canonical entity. Recovery no longer
queues these unscoreable rows as actionable. Queue reduction from this correction
must not be counted as newly published content or throughput improvement.

A three-record trial started at 13:21:26. Two marketplace batches completed six
native updates; two news batches completed without errors. Maximum worker times
were 7.41 and 9.48 seconds respectively. An additional guard clamps marketplace
cohorts containing unclassified records to two, including mixed cohorts and
checkpoint resumes; the trial did not establish relevance-model throughput.

The baseline dispatcher generated only one HTTP request per wake-up even with
two eligible domains. A bounded capacity-fill dispatcher was tested and applied
at 13:25:02, preserving the authoritative claim mutex and two-worker ceiling.

At 13:25:04, a marketplace worker committed three real records, then failed to
finalize through the Data API: `Could not query the database for the schema cache.
Retrying.` The run ledger preserved the failure. The three staging records were
already committed; their ten-minute lease remained intact until 13:35:05.314.
The batch/concurrency trial was rolled back instead of increasing further.

The error describes a connection failure during schema-cache building, rather
than proving connection-pool saturation; see the official
[PostgREST error reference](https://supabase.com/docs/guides/api/rest/postgrest-error-codes).
It followed a schema migration, but the available logs do not establish whether
DDL, added concurrency or another transient condition caused it. A snapshot showed
18 idle PostgREST connections. No compute/pool-size increase is justified from
this evidence. News subsequently resumed successful processing at the baseline.

After lease expiry, the original worker recovered all three records by 13:36:29.
All queue generations were acknowledged, leases cleared and the native audit
still showed exactly one commit per record. Fourteen runs completed successfully
after rollback with no further failures. All five domain queues had zero errors;
events, personalities, venues and cities were idle, while marketplace/news
continued processing their real backlog. No higher limits were retained.

## Checks and retained changes

The readiness correction, model-cohort cap and read-only operational snapshot are
retained. Larger batches and the capacity-fill dispatcher are reverted. The SQL
suite passed **11 isolated PostgreSQL suites**, covering quality readiness, bulk versus model cohorts, global/per-domain
limits, wake-up coalescing and rollback, alongside the earlier native commit and
lease tests. The TypeScript runner/cohort suites passed 22 tests.

Health advisors reported no findings; security warning counts stayed at the
baseline 3/7/20. There were no orphan crons or independently scheduled queue-stage
controls. Existing unrelated migrations, source edits and pause decisions were
preserved.

Run `scripts/sql/ingestion-load-health.sql` for a read-only snapshot. Its one-hour
window deliberately retains historical failures and canaries: compare their
timestamps with each domain's cutover and trial before interpreting normal-load
statistics. Cohort rows are per-run selections, not unique published entities.

Before another scale-up, make finalization resilient to transient Data API
failures, observe a longer ordinary workload, and include actual relevance-model
traffic. Increase one resource limit at a time and keep a tested rollback.

## Event/news backlog recovery — 2026-11-30

[PR #6010](https://github.com/tmaeder/queer-guide-hub/pull/6010) merged as
`6b64abd03e226498d3787fca9832aa5d163a7ae7`. Supabase deployment
`46390823894` applied committed migration `99991796026953` at 09:29:28 UTC
(10:29:28 Zurich). All six live function bodies match the committed source.
Validation passed: 72 focused tests, isolated PostgreSQL lock/retry/receipt and
publication-gate regressions, 2,545 deployment edge tests, and 453 browser checks.

Native event and news backlog selectors bind queue IDs before scanning. Staging
contention defers the scoped selection; canonical lock contention has a one-second
budget and checkpoints for a 30-second retry. Missing-source-evidence deferrals
retain one hour. Expected geographic refusals remain rejected and audited without
pausing healthy peers. Default shared concurrency remains two; a tested opt-in
third slot is available only when workload and recovery evidence justify it.

At 09:29:59 UTC, a rollback-only canary replayed actual approved source evidence:
two event updates and one news update completed in 771 ms. The known ambiguous
event remained rejected and three rejected news rows were excluded. Before/after
hashes match for staging, queue rows, native audits and both canonical tables.
A separate live lock-injection attempt stopped at its readiness guard before
writes; production lock contention was not established by that attempt. The
successful contention/recovery tests used isolated PostgreSQL sessions.

At 09:30:09 UTC, nine stale queue errors were acknowledged under exact-ID,
generation, lease and canonical-outcome guards: five already published events,
one geographic rejection and three rejected news rows. Previous failures remain
in historical runs/receipts and recovery metadata. The auto-paused event parent
was resumed. Queue errors and committed-but-unacknowledged rows became zero.
The first normal post-deployment marketplace run updated two actual products,
completed in 3.66 seconds and finalized with one receipt and no retry.

At 09:30:46 UTC, marketplace batch size moved from two to three for a measured
trial. Unclassified/mixed model cohorts remain capped at two, the 32-batch hourly
budget is unchanged, and shared concurrency remains two. After the natural hourly
reset, sixteen ordinary three-record runs succeeded. At 12:35 UTC, all 192 ordinary
ingestion runs since the trial were successful: 123 native writes, zero queue
errors, zero out-of-cohort commits and zero missing finalization receipts.
The three unavailable products remain deferred at classification with empty
source descriptions and no queue errors. No provider budget or approval gate
was relaxed.

## Remaining automation blockers — 2026-11-30

[PR #6012](https://github.com/tmaeder/queer-guide-hub/pull/6012) bounds venue
matching and review reconciliation before expensive source-proof scans. Rotating
cursors preserve eventual coverage; manual holds, country checks and ambiguity
gates remain intact. The marketplace claimer now preserves enqueue order when
applying the two-record mixed/model cohort cap. A previously starved real product
was committed and acknowledged by ordinary run 1214646. Batch three was retained
for classified cohorts; shared concurrency remains two.

A concurrent release applied a later migration first. The never-applied file was
renumbered in [PR #6014](https://github.com/tmaeder/queer-guide-hub/pull/6014),
without changing SQL. Deployment 46413753365 applied version 99991796037874;
version 99991796032112 remains correctly absent. Five live function bodies and
their owner/ACL/security attributes match the reviewed source. Both PostgreSQL
regression suites, parser tests and required CI passed.

The full real-data venue/review rollback canary completed in 5.71 seconds. After
resume, six consecutive native jobs at 12:10–12:35 UTC succeeded in 8.81–18.21
seconds.
Image backfill, image quality, marketplace link checking and description
enhancement schedules are active with zero consecutive failures. Registry/cron
preview shows no drift; the health advisor reports no findings.

RSS initially recovered with three-feed limits, then hit fresh CPU exhaustion.
The interrupted IN Magazine feed succeeded alone with ten real items and HTTP
200. Runtime collection now requests one feed every minute, preserving sixty
feeds/hour. [PR #6016](https://github.com/tmaeder/queer-guide-hub/pull/6016) makes
that one-feed/twenty-item limit mandatory for legacy callers too; deployment
46417307182 succeeded. Ordinary collection then exposed rich-text CPU exhaustion
on single Prism and GenderGP feeds. Real Prism probes returned HTTP 200 at one,
three and five items, but HTTP 546 at ten. GenderGP succeeded at five items.

[PR #6018](https://github.com/tmaeder/queer-guide-hub/pull/6018) adds a 64K
input-text budget before admitting the next rich article to cleanup. Articles
remain complete; one larger entry may run alone. Small entries retain the
twenty-item ceiling. The downloaded real feed replay admits three Prism articles,
five GenderGP articles and seven each from IN Magazine and Gay Passport. Eight
Deno regressions and entrypoint typecheck passed. All required CI passed;
deployment 46418817536 succeeded with 2,565 edge tests passing. Live RSS version
2040 matches both committed entrypoint and parser. Legacy requests for fifteen
feeds/one hundred articles now return HTTP 200 with three complete Prism articles
and five complete GenderGP articles. First ordinary runs also passed; the 12:30
collector staged a new real podcast article (staging ID
`a5f0ebe6-332a-47ed-8a6a-987f15a3e971`). Seven consecutive ordinary runs at
12:30–12:36 UTC finalized successfully: 91 items examined, one new item staged,
zero failed items. The eighth request also returned HTTP 200. Five completed
version-2040 shutdown samples used at most 1,359 ms CPU; no CPU termination or
error logs appeared in the observed window. Historical CPU failures remain
recorded. Marketplace batch three,
news batch four and shared concurrency two are retained; no further increase was
made during RSS recovery.

At final validation, queue errors and committed-but-unacknowledged rows remain
zero, all six repaired automation schedules are active with zero failure
counters, cron/registry drift is zero and the health advisor has no findings.
The three unavailable products retain empty descriptions and hourly
missing-evidence deferrals; no content was fabricated or forced through gates.
The RSS observation window is short; no additional concurrency increase was
retained. Only marketplace/news supplied sustained runnable queue work, so a
third shared worker has no demonstrated benefit yet.

## Extended RSS recovery and renewed tuning — 2026-11-30

Observed normal production load from 13:30 to 14:12:46 CET (12:30–13:12:46 UTC),
including the normal hourly rollover. All 43 RSS requests returned HTTP 200:
632 feed items examined, 18 newly staged records, zero failed items and zero
resource-limit responses. At the RSS checkpoint, 42 runs were finalized and the
latest response awaited the ordinary scheduled reaper. Recent source rows showed
no errors. No source fetches or ingestion cohorts were forced for this validation.

Seventeen version-2040 shutdown samples completed normally: maximum CPU 1,478 ms,
p95 1,382.8 ms. No CPU termination or error log appeared in the observed window.
The one-feed/minute, twenty-item and 64K input-text limits remain intact.

The same window had 40 successful domain ingestion runs, six native writes,
zero out-of-cohort writes, zero missing receipts, zero queue errors and zero
committed-but-unacknowledged rows. The 18 new RSS rows include two insertions,
two updates and fourteen rows retaining publication/review gates. Fresh checks
passed eight RSS tests, six actual-handler cohort tests and six isolated
PostgreSQL regression groups covering locking, receipt replay, publication
gates, FIFO, model cohorts and worker limits. Cron/registry drift remains zero;
the health advisor reports no findings.

News batch four was temporarily raised to five at 13:59:28 CET, with its hourly
cap of forty and shared concurrency two unchanged. No news work arrived during
that trial, so four was restored at 14:05:14. A subsequent real six-record burst
ran successfully as four plus two. Five was retried at 14:07:43; three ordinary
cohorts succeeded, but their maximum size was three. No full five-record cohort
arrived, so four was restored at 14:12:42. No throughput gain is claimed from
these trials; no higher limit was retained without a representative sample.

Final live limits: marketplace three records / thirty-two claims per hour,
news four / forty per hour, shared workers two. All five queues have zero
runnable rows at the final snapshot. Only the three unavailable products remain
pending, with empty source descriptions, classification-stage hourly deferrals
and no queue errors. Their evidence was not changed. No provider budget was
reset and no production schema/history changes were made. Additional batch or
concurrency increases need representative runnable work; synthetic work was not
created to justify them.

## Full-hour continuation and retained news batch five — 2026-11-30

Continued through 13:30–14:30 CET (12:30–13:30 UTC). All sixty ordinary RSS
requests returned HTTP 200, with 891 feed items examined, forty-one new records
staged and zero failed items/resource-limit responses. Twenty-five completed
RSS shutdown samples used at most 1,478 ms CPU (p95 1,311.6 ms); no CPU
termination or error log appeared in the hour. Live version 2040 still contains
the one-feed, twenty-item and 64K input-text guards.

A later twelve-record burst confirmed ordinary demand after the earlier short
trials. At 14:16:05 CET, news batch five was retried with the forty-claim hourly
budget and shared concurrency two unchanged. Seven ordinary news runs succeeded
through final validation at 14:32:36 CET.
Run 1217971 processed a full five-record cohort in 9.204 seconds: all five
validated and deduplicated, review holds retained, and one finalization attempt.
Receipt `23b53c5a-19a4-4e4d-b48a-5c6b5dd15058` acknowledges all five queue rows.
The five records required review, so canonical commits correctly skipped them.
News batch five is retained. Only one full five-record sample was observed;
no p95 throughput improvement or five-record canonical-write benchmark is claimed.

New marketplace load supplied ordinary three-record native listing updates and
two-record model cohorts. A guarded attempt to raise marketplace to four did
not apply: the normal dispatcher had already consumed the classified prefix.
Remaining mixed cohorts kept their two-record model cap. Marketplace stays at
three / thirty-two claims per hour. Only marketplace/news supplied concurrent
runnable work, so shared concurrency stays at two.

The hour recorded sixty successful domain runs and nineteen native writes, with
zero queue errors, out-of-cohort writes, missing receipts or unacknowledged
commits at the validation snapshot. The forty-one new RSS rows include three
insertions, two updates and thirty-six rows retaining review/publication gates.
All eight checked ingestion/maintenance parents remain active with zero failure
or partial counters. Fourteen fresh RSS/cohort tests passed; cron/registry drift
is zero. No schema/history changes, provider-budget resets or forced source work
were used. The three unavailable products completed ordinary retries and remain
deferred with empty descriptions and no queue errors.

At 14:32:36 CET, the scheduled reaper had finalized all sixty hour-window RSS
runs successfully. No HTTP responses remained pending and no recently fetched
source in that window retained an error. Final live controls confirm marketplace
three, news five, shared workers two and the original hourly budgets. All three
unavailable products remain deferred, with empty descriptions and no queue error.
