# Review queue latency follow-up

Production verification after PR #5939 found one 8,729.5 ms ready-page call,
although subsequent calls took 602.6–1,358.7 ms. This is too close to the
authenticated API's eight-second statement timeout to accept as consistently
responsive.

## Remaining work in the read path

The full worklist plan still touched 51,999 shared buffers in one measured
execution. It read the active cases twice and scanned all research and
automation jobs twice, even though the response contained only 50 records.
The global preference for hash joins helped bulk classification but also
flattened the final page lookup into another full active-case scan.

The stage expression additionally extracted two values from JSON evidence:
the research job's `decision_ready` flag and the automation job's blocker
`reason`. That caused evidence payloads to be fetched and decompressed for
counting, independently of the page limit.

The case table had not been vacuumed since its stored-column rewrite. A
production `VACUUM (ANALYZE)` enabled the covering index's index-only path.
The normal autovacuum threshold was too high for the relatively small active
subset of this table, so that maintenance benefit needs a table-specific policy.

## Change

- Store the two classification values in generated columns, preserving their
  exact JSON-to-text/boolean semantics for every writer.
- Keep the existing live worklist view and its status, fingerprint, staging
  eligibility and source authorization rules.
- Correlate hydration with the already limited page IDs using a lateral
  primary-key lookup. `OFFSET 0` prevents the optimizer flattening that lookup
  into a whole-table join. The bulk count path still uses hash joins.
- Lower vacuum/analyze thresholds only on the three review tables.
- Vacuum and analyze the rewritten tables outside migration transactions.

Before the generated-column change, the bounded page lookup already changed
the case/job hydration scans into 50 primary-key probes and reduced one
observed plan from 51,999 to 19,507 shared buffers. These measurements are from
different live-load moments and are structural evidence, not a latency SLA.

## Verification and rollback

All four migrations were applied to production on 2026-11-29, with versions
`20261129132055`, `20261129132639`, `20261129132640`, and `20261129132648`.
The files match the SQL recorded in production migration history.

The final measured plan touched 4,964 shared buffers (90.5% fewer than the
51,999 baseline) and took 237 ms with no disk reads. Count classification scans
the job tables once; hydration uses 50 primary-key probes per table.

Thirty authenticated production RPC reads, each after `DISCARD PLANS`, covered
all three scopes, three sort modes, two pages, staging filtering and text search
over several background-job cycles. Database elapsed time was 169–1,507 ms,
median 252 ms and nearest-rank p95 588 ms. Ordinary reads were at most 324 ms;
the maximum was text search. These are replanned reads, not forced cold disk
cache tests. See the adjacent results JSON for every sample.

The expanded regression completed in about 14.6 seconds: 24 full response
comparisons passed, generated values and stage/eligibility multiplicities
matched, and a non-staff caller was rejected. An earlier full-join version of
the regression itself timed out; materializing just IDs/stages and comparing
with `EXCEPT ALL` fixed that test plan. It is not part of the deployed RPC.

The live admin interface loaded records, switched to Research, paginated and
searched successfully. Observed click-to-render times including automation
overhead were 487 ms for pagination and 1,040 ms for search including debounce.
Post-deployment logs through 13:38 UTC contained no review-worklist RPC timeout;
other endpoints and the superseded regression did have timeouts. No review
decisions were changed during verification. This finite sample cannot guarantee
latency under every future database load.

`supabase/tests/review_worklist_read_performance.sql` compares complete JSON
responses across staff roles, sorting, filters and pagination in one snapshot.
It also checks every generated value against the original evidence and compares
live eligibility and stage classification with the prior view expression.
No review decision is committed by that test.

For rollback, restore the prior view and read-function definitions from the
applied migration history. The generated columns can remain while investigating;
they are derived from the original evidence and do not change review decisions.
Do not alter applied migration versions or rewrite their SQL.
