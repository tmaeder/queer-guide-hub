#!/usr/bin/env node
/**
 * Trust-&-safety release gates.
 * Called by .github/workflows/trust-safety-gates.yml
 *
 * Calls the trust_safety_gate_status() RPC and:
 *   - exits 1 if any CRITICAL gate has failing > 0 (blocks release)
 *   - warns (exit 0) on HIGH gate failures
 *
 * Harm-anchored gates from docs/audits/2026-06-05-trust-safety-audit.md §4.
 */

import {
  callRpc,
  notEvaluated,
  notEvaluatedMessage,
  readGateSnapshot,
  retryWhileNotEvaluated,
} from './lib/gate-rpc.mjs'
import { applyCanonicalPersonGate } from './lib/person-provenance-gate.mjs'

const BASE = process.env.SUPABASE_URL
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY

if (!BASE || !KEY) {
  console.warn('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY not set — skipping trust-&-safety gates')
  process.exit(0)
}

const callGates = () =>
  callRpc(`${BASE}/rest/v1/rpc/trust_safety_gate_status`, {
    method: 'POST',
    headers: {
      apikey: KEY,
      Authorization: `Bearer ${KEY}`,
      'Content-Type': 'application/json',
    },
    body: '{}',
  })

// THE SNAPSHOT IS READ FIRST (2026-12-11, 99991797022242). The hourly
// gate_snapshots_refresh cron computes this function with a 240s budget, the
// same way it already serves release_gate_checks below. readGateSnapshot()
// returns null when the row is missing, older than 90 minutes or its last
// refresh failed, and the function is then called live exactly as before, so a
// snapshot can only make this gate faster, never laxer.
//
// Why it is needed even after 99991797011897's cheaper arm applies: on
// 2026-12-11 a 1M-row generate_series took 6,056 ms on prod (CPU starved by a
// concurrent bulk dedup cleanup), and the cheaper arm still measured 2.9-3.8s
// against the 8s service_role ceiling. Its floor is ~45k block touches, so no
// equivalent SQL leaves real headroom while the instance is that loaded.
// The snapshot is re-read on every attempt: one may land during a retry wait.
const attemptGates = async () =>
  (await readGateSnapshot(BASE, KEY, 'trust_safety_gate_status')) ?? (await callGates())

// A gate script has THREE outcomes and only two are about the gate: it passed,
// it was breached, or IT WAS NEVER EVALUATED. The third must read as neither of
// the others, or the PR goes red for a reason unrelated to its diff — on a
// REQUIRED check. `notEvaluated()` (scripts/lib/gate-rpc.mjs) owns which
// conditions count, shared with the sibling gate scripts so they cannot drift
// apart on it.
//
// THERE ARE TWO SUCH CONDITIONS AND ONLY ONE WAS HANDLED HERE UNTIL 2026-10-14.
// A Postgres 57014 is `authenticator`'s 8s statement_timeout: the server gave
// up mid-query. The other is a TRANSPORT STALL, where `fetch` throws instead of
// returning a response — so a branch reading `57014` out of a response body is
// structurally unreachable and the script dies on an unhandled rejection with a
// raw stack trace. Measured on #4404's head 09fdf873f: this script at line 32
// (18:26:19 -> 18:31:21) and check-data-quality-gates.mjs at line 34 (18:26:22
// -> 18:31:25) — two jobs, two runners, both the FIRST call, both dead at
// exactly five minutes (undici's headers timeout), ending four seconds apart,
// on a documentation-only diff. Same condition, different clock running out.
//
// Measured 2026-10-10 on the live instance, after this fired on #4275 (green on
// the previous head 20 minutes earlier, with the identical diff): the function
// is **294 ms / 55,096 blocks / zero temp spill** cold-planned, and 800 ms warm,
// against the 8,000 ms ceiling — 27x headroom. An 8-second timeout on that is
// contention, not cost, which is why this retries rather than shaving arms: a
// 20% optimisation does not survive a 6x spike. The claim in the trailing
// comment below — that what is left "answers in well under a second" — was
// re-measured and still holds, so nothing here needs optimising.
//
// THAT STOPPED BEING TRUE BY 2026-12-11. pg_stat_statements: 2,130 calls, mean
// 2.4s, max 8.0s; on #6477 the call AND this retry both hit 57014. The cost had
// grown into the dup_integrity arm, which hashed the whole venues and
// news_articles primary keys through index-only scans on a stale visibility map
// (98k blocks, ~95k of them that arm). 99991797011897 probes each distinct
// parent once and sets enable_indexonlyscan = off: same rows, verified in one
// snapshot, arm blocks 95k -> 61k, venues arm ~2x and news arm ~5-25x faster on
// the same starved instance. Contention still matters, so the retry stays.
//
// Deliberately LOUD, and the retry count stays at ONE (a schema-cache reload is
// the one exception, see below). A retry that quietly
// succeeds is how a function creeps back toward the ceiling unnoticed.
//
// THE RETRY IS DELAYED, AND THAT DELAY IS THE WHOLE FIX. It is the lesson #3996
// paid for on the sibling script: an immediate retry puts both attempts inside
// the SAME contention window and both time out seconds apart. Contention here
// lasts minutes, not milliseconds, so an instant retry re-samples nothing.
//
// Gated on the two NON-EVALUATIONS only. Any other non-ok status — a 403, a
// 404, a 500 naming a real error — is the server answering, and still fails
// immediately: a real gate breach must never be retried into silence. And a
// non-evaluation never becomes a pass; it still exits 1 below, because "we
// could not look" reading as "nothing found" is the vacuous green this repo
// keeps recording. What changed is that the run now SAYS which of the three
// happened instead of printing a stack trace.
//
// THE SCHEDULE IS PER CAUSE since 2026-12-22 (`retryDelaysFor` in gate-rpc.mjs).
// A PostgREST schema-cache reload (503 PGRST002) follows every migration applied
// to prod and was measured at 38-52s, so a single 30s retry landed inside it;
// that cause alone retries at 15/30/45/60/60s (back-to-back
// reloads from one `db push` were measured at up to ~180s). Every other non-evaluation keeps the
// one 30s retry described above.
const res = await retryWhileNotEvaluated(attemptGates, { label: 'trust_safety_gate_status()' })

if (notEvaluated(res)) {
  console.error(notEvaluatedMessage('trust_safety_gate_status()', res))
  console.error(
    '  If it was a 57014, the database was busy or the function has regressed — measure it on a ' +
      'quiet instance before concluding which.',
  )
  process.exit(1)
}
if (!res.ok) {
  // The body is printed because without it this line read `HTTP 500` and named
  // no cause, so diagnosing the #4275 occurrence needed a query against prod
  // rather than the CI log. A failed probe has to say WHY it failed.
  console.error(`✗ trust_safety_gate_status RPC → HTTP ${res.status}: ${res.body}`)
  process.exit(1)
}

// The legacy RPC uses a Wikidata ID as its sole provenance proxy. The current
// release predicate also accepts stored source evidence and checks invalid IDs,
// indexable profiles and ally claims. Use that deployed policy, without changing
// any record or inventing an identifier just to satisfy an obsolete proxy.
const callPersonGate = () => callRpc(`${BASE}/rest/v1/rpc/release_gate_checks`, {
  method: 'POST',
  headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
  body: '{}',
})
const personReport = await retryWhileNotEvaluated(
  async () => (await readGateSnapshot(BASE, KEY, 'release_gate_checks')) ?? (await callPersonGate()),
  { label: 'Person provenance gate (release_gate_checks)' },
)
if (notEvaluated(personReport)) {
  console.error(notEvaluatedMessage('Person provenance gate (release_gate_checks)', personReport))
  process.exit(1)
}
if (!personReport.ok) {
  console.error(`Person provenance gate did not evaluate: HTTP ${personReport.status}`)
  process.exit(1)
}
let gates
try {
  gates = applyCanonicalPersonGate(res.data, personReport.data)
} catch (error) {
  console.error(`Person provenance gate did not evaluate: ${error.message}`)
  process.exit(1)
}
console.log('Person provenance: evaluated the current release_gate_checks() policy')
const critical = gates.filter((g) => g.severity === 'critical')
const high = gates.filter((g) => g.severity === 'high')

console.log('Trust-&-safety gates:')
for (const g of [...critical, ...high]) {
  const mark = g.failing > 0 ? (g.severity === 'critical' ? '✗' : '⚠') : '✓'
  console.log(`  ${mark} [${g.severity}] ${g.gate} = ${g.failing}  (${g.detail})`)
}

const failedCritical = critical.filter((g) => g.failing > 0)
const failedHigh = high.filter((g) => g.failing > 0)

if (failedHigh.length > 0) {
  console.warn(`⚠ ${failedHigh.length} HIGH gate(s) over threshold: ${failedHigh.map((g) => g.gate).join(', ')}`)
}

// The search_facets / search_hybrid candidate-set parity gate used to run here.
// It now lives in scripts/check-search-facets-parity.mjs as a schedule-only step,
// because it reads live prod (so it can only report a divergence that landed
// BEFORE the PR it blocks) and because its 10 full-corpus scans have no headroom
// under the 8s statement_timeout PostgREST inherits from `authenticator`. Both
// reasons, and the measurements behind them, are in that file's header.
//
// Everything left in this script is a table count. Both RPCs are normally read
// from gate_snapshots; the live fallback is what has to fit the 8s ceiling.

if (failedCritical.length > 0) {
  const names = failedCritical.map((g) => g.gate)
  console.error(`✗ ${names.length} CRITICAL gate(s) breached — blocking: ${names.join(', ')}`)
  process.exit(1)
}

console.log('✓ All CRITICAL trust-&-safety gates pass')
