/**
 * One classification of "the gate did not run", shared by the gate scripts that
 * retry on it.
 *
 * A gate script has THREE outcomes and only two of them are about the gate: it
 * passed, it was breached, or IT WAS NEVER EVALUATED. The third must read as
 * neither of the others — that is the whole reasoning already written out in
 * check-trust-safety-gates.mjs, and this module exists so the four scripts
 * cannot drift apart on what counts as the third (the scripts/lib/
 * remote-migrations.mjs precedent: one fetch so two callers cannot disagree
 * about what "applied" means).
 *
 * WHY A SECOND NON-EVALUATION EXISTS, measured 2026-10-14. Those scripts gated
 * their retry on a Postgres 57014 in the RESPONSE BODY, which can only be read
 * once a response exists. `fetch` does not always produce one: on a transport
 * stall it THROWS, so the 57014 branch is structurally unreachable and the
 * script dies on an unhandled rejection with a raw stack trace. Observed on
 * #4404's head 09fdf873f — `Trust & safety gates` at check-trust-safety-gates
 * .mjs:32 (18:26:19 -> 18:31:21) and `Critical data-quality gates` at
 * check-data-quality-gates.mjs:34 (18:26:22 -> 18:31:25): two different
 * scripts, two different jobs, two different runners, both the FIRST RPC call,
 * both dead at exactly five minutes (undici's default headers timeout) and
 * ending four seconds apart. In the same job `check-definer-view-grants.mjs`
 * then took 3m41s for three checks that normally take about a second, and
 * everything after 18:35:07 ran at normal speed. That is one prod stall
 * spanning ~18:26-18:35, not two script bugs, and the PR's diff was one
 * documentation file.
 *
 * SO A THROW AND A 57014 ARE THE SAME CONDITION HERE, and the difference is
 * only WHERE the clock ran out: undici gave up client-side at 300s, or Postgres
 * gave up server-side at the 8s `authenticator` ceiling. Neither evaluated a
 * gate. Both get the one delayed retry; neither may be mistaken for a breach.
 *
 * WHAT THIS DELIBERATELY DOES NOT DO: it never converts a non-evaluation into a
 * pass. A gate that could not run must still fail its check — these are
 * trust-&-safety and data-quality gates, and "we could not look" reading as
 * "nothing found" is the vacuous-green failure this repo keeps recording. The
 * improvement is that the run now says which of the three happened instead of
 * printing a stack trace.
 */

/**
 * `status` for a call that produced no HTTP response at all. Zero is chosen
 * because no real HTTP status is 0, so `status === 0` cannot collide with a
 * server answer, and the scripts' existing `HTTP ${status}` logging still
 * prints something truthful.
 */
export const NO_RESPONSE = 0

/** Pull a usable short cause out of whatever `fetch` threw. */
function causeOf(err) {
  return (
    err?.cause?.code ??
    err?.code ??
    err?.cause?.name ??
    err?.name ??
    'unknown'
  )
}

/**
 * Call a PostgREST RPC and NEVER throw.
 *
 * Returns `{ ok, status, body, data }`:
 *   - ok    — the response was 2xx AND its JSON parsed
 *   - status— the HTTP status, or NO_RESPONSE when there was no response
 *   - body  — the error text (null when ok), always a string when not ok, so a
 *             caller's `body?.includes(...)` keeps working unchanged
 *   - data  — the parsed JSON when ok, else null
 *
 * The three failure shapes are reported apart in `body` because they need
 * different fixes: no response at all (transport), a non-2xx (the server
 * answered, and 57014 lives here), and a 2xx whose body would not parse.
 */
export async function callRpc(url, init) {
  let res
  try {
    res = await fetch(url, init)
  } catch (err) {
    return {
      ok: false,
      status: NO_RESPONSE,
      body: `fetch failed before any HTTP response (${causeOf(err)}: ${err?.message ?? err})`,
      data: null,
    }
  }

  if (!res.ok) {
    let body
    try {
      body = await res.text()
    } catch (err) {
      // The status is real and is the thing worth reporting; losing the body is
      // not worth losing the status over.
      body = `<response body unreadable: ${causeOf(err)}>`
    }
    return { ok: false, status: res.status, body, data: null }
  }

  try {
    return { ok: true, status: res.status, body: null, data: await res.json() }
  } catch (err) {
    // A 2xx the caller cannot parse evaluated no gate either, but it is NOT a
    // transport stall and must not claim to be one.
    return {
      ok: false,
      status: res.status,
      body: `response was HTTP ${res.status} but its body did not parse as JSON (${causeOf(err)})`,
      data: null,
    }
  }
}

/**
 * Cloudflare's origin-side 5xx range: 520 unknown error, 521 origin down, 522
 * connection timed out, 523 origin unreachable, 524 a timeout occurred, 525/526
 * TLS, 527 railgun. Every one means the CDN could not get a usable response out
 * of the origin. Supabase sits behind Cloudflare and PostgREST never emits any
 * of them, so the range is unambiguous — it is always the CDN talking ABOUT the
 * origin, never the origin answering about a gate.
 */
export const CF_ORIGIN_ERROR_MIN = 520
export const CF_ORIGIN_ERROR_MAX = 527

function isCloudflareOriginError(status) {
  return (
    typeof status === 'number' &&
    status >= CF_ORIGIN_ERROR_MIN &&
    status <= CF_ORIGIN_ERROR_MAX
  )
}

/**
 * Did this call fail to EVALUATE the gate, as opposed to finding it breached?
 *
 * Only these four, and the narrowness is the point: anything else — a 403, a
 * 404, a 500 naming a real error — is the server answering, and retrying it
 * would retry a genuine breach into silence.
 *
 * THE FOURTH WAS MEASURED 2026-10-17. `release_gate_checks` came back
 *   HTTP 522: <!DOCTYPE html>…  (Cloudflare "connection timed out")
 * at 06:28, during a window in which the Postgres instance was saturated — 35
 * active client backends, and a trivial `pg_stat_activity` read could not even
 * get a connection. A 522 matched NONE of the other arms: its status is a real
 * number so it is not NO_RESPONSE, and its body is Cloudflare's HTML
 * interstitial so it carries neither PGRST002 nor 57014. It fell through to
 * "the server answered" and hard-failed with no retry, reddening `Critical
 * data-quality gates` on a PR whose diff could not affect it. Not novel either:
 * CLAUDE.md records a Supabase 522 turning all 21 open PRs red at once on
 * 2026-09-05.
 *
 * IT IS THE PUREST "COULD NOT LOOK" OF THE FOUR. With a 57014 the query at
 * least reached Postgres; with PGRST002 the request at least reached PostgREST;
 * with a throw it at least left this process. Here the CDN is reporting that it
 * never got an answer to relay.
 *
 * MATCHED ON THE STATUS RANGE AND NOT ON A BLANKET 5xx, and that bound is
 * load-bearing: a Postgres 57014 arrives as **HTTP 500** with the code in the
 * body, and a 500 naming a real error is the server answering. Widening to 5xx
 * would retry genuine breaches into silence, which is the one thing this module
 * must never do. 520-527 is safe precisely because PostgREST cannot produce it.
 *
 * THE THIRD WAS MEASURED 2026-10-17. PostgREST answers
 *   503 {"code":"PGRST002","message":"Could not query the database for the
 *        schema cache. Retrying."}
 * when it cannot reach Postgres at all — it could not even load the schema to
 * route the call, so it evaluated nothing. Observed failing `No API-role
 * writes on SECURITY DEFINER views` on #4470 during one of that day's
 * saturation stalls, i.e. reporting a security gate it never ran as a security
 * FAILURE. That is the same category error as the 57014 and the transport
 * throw, one layer further out.
 *
 * Matched on the PGRST002 CODE, not on a bare 503: a 503 carrying some other
 * body is not necessarily PostgREST declining to serve, and widening this is
 * exactly how a real breach gets retried into silence.
 */
export function notEvaluated(result) {
  if (!result || result.ok) return false
  if (result.status === NO_RESPONSE) return true
  if (isCloudflareOriginError(result.status)) return true
  if (isSchemaCacheReload(result)) return true
  return Boolean(result.body?.includes('57014'))
}

/** Human-readable reason, for a log line that has to name which happened. */
export function stallReason(result) {
  if (!notEvaluated(result)) return null
  if (result.status === NO_RESPONSE) return 'no HTTP response (transport stall)'
  if (isCloudflareOriginError(result.status)) {
    return `Cloudflare could not reach the origin (HTTP ${result.status})`
  }
  if (isSchemaCacheReload(result)) return 'PostgREST schema cache reloading (PGRST002)'
  return 'Postgres statement_timeout (57014)'
}

/**
 * PostgREST's schema cache is being (re)loaded, so it answers every request
 * with 503 PGRST002 until the load finishes.
 *
 * MEASURED 2026-12-19 from production PostgREST logs: every schema reload —
 * triggered by any DDL, i.e. every migration applied to prod, many per day —
 * took **38-52 seconds** (`Schema cache queried in 40924.3 milliseconds`, etc.;
 * reloads at 09:10, 10:52, 12:19, 12:52, 13:23, 13:59, 14:32, 17:19-17:25 and
 * 18:36 UTC that day). The gate scripts' one retry waited 30s, which lands
 * INSIDE that window, so #6892 and #6904 went red the same afternoon for a
 * reload rather than for anything in their diffs.
 *
 * RE-MEASURED 2026-12-22 (postgrest_logs, PGRST002 counted per 10 s): one
 * reload served PGRST002 for ~50-60 s, starting ~30 s after the reload message;
 * the query itself took 42.7-55.1 s (940 relations, 883 relationships, 2,302
 * functions). A `db push` sends SEVERAL reload messages, and those reloads run
 * back to back: 07:44:30-07:46:50 (~140 s), 11:47:40-11:49:50 (~130 s) and
 * 07:54:40-07:57:40 (~180 s, with one ~30 s gap). Not every reload produces
 * PGRST002 at all — 08:23 and 12:38 produced none.
 *
 * Status AND code are both required. PGRST002 is only ever sent with a 503, and
 * requiring the status keeps a body that merely MENTIONS the code (an error
 * message quoting it, say) from buying the longer schedule below.
 */
export function isSchemaCacheReload(result) {
  return Boolean(
    result && !result.ok && result.status === 503 && result.body?.includes('PGRST002'),
  )
}

/**
 * How long to wait before each retry, by cause. The schedule is chosen from the
 * cause of the MOST RECENT failure, so a reload that clears into a 57014 does
 * not keep the reload's budget.
 *
 * - Schema-cache reload: 15s, 30s, 45s, 60s, 60s — 210s of waiting in total.
 *   90s covers ONE reload, but the back-to-back reloads a `db push` triggers
 *   were measured at up to ~180s, so 90s would still have lost those. It stops
 *   as soon as one attempt evaluates, so a single short reload costs 15-45s.
 *   Backoff rather than one long sleep for the same reason.
 * - Everything else that counts as not evaluated (transport stall, 57014,
 *   Cloudflare 52x): ONE retry after 30s, unchanged. Those scripts deliberately
 *   keep that at one — a retry that quietly succeeds is how a function creeps
 *   back toward its ceiling unnoticed — and a reload is the one cause whose
 *   duration is known and has nothing to do with the gate's own cost.
 * - A real server answer: no retry at all. Never widen this.
 */
export const SCHEMA_RELOAD_RETRY_DELAYS_MS = Object.freeze([15_000, 30_000, 45_000, 60_000, 60_000])
export const DEFAULT_RETRY_DELAYS_MS = Object.freeze([30_000])

export function retryDelaysFor(result) {
  if (!notEvaluated(result)) return []
  return isSchemaCacheReload(result) ? SCHEMA_RELOAD_RETRY_DELAYS_MS : DEFAULT_RETRY_DELAYS_MS
}

const realSleep = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * Run `attempt()` (which must return a callRpc-shaped result) and retry it while
 * the result is a NON-EVALUATION, on the schedule `retryDelaysFor` picks.
 *
 * Returns the last result unchanged. It never converts a non-evaluation into a
 * pass: if every retry is spent the caller still sees `notEvaluated(res)` true
 * and must exit non-zero naming `stallReason(res)`. Any other failure returns
 * after the FIRST attempt, so a genuine breach is never retried into silence.
 *
 * `sleep` and `log` are injectable so the behaviour is tested without waiting.
 */
export async function retryWhileNotEvaluated(
  attempt,
  { label = 'RPC', sleep = realSleep, log = (m) => console.warn(m) } = {},
) {
  let res = await attempt()
  let retries = 0
  while (notEvaluated(res)) {
    const delays = retryDelaysFor(res)
    if (retries >= delays.length) break
    const wait = delays[retries]
    log(
      `⚠ ${label} did not evaluate — ${stallReason(res)}. ` +
        `Retry ${retries + 1}/${delays.length} in ${wait / 1000}s.`,
    )
    await sleep(wait)
    retries += 1
    const t0 = Date.now()
    res = await attempt()
    log(
      `⚠ ${label} retry ${retries} ${notEvaluated(res) ? 'did NOT evaluate' : res.ok ? 'SUCCEEDED' : 'answered with an error'} ` +
        `after ${Date.now() - t0}ms.`,
    )
  }
  return res
}

/**
 * The one line a script prints when it gives up on a non-evaluation, so every
 * adopter says the same thing and none of them can read as a breach or a pass.
 */
export function notEvaluatedMessage(label, result) {
  return (
    `✗ ${label} — not evaluated: ${stallReason(result)}. This check measured NOTHING; ` +
    'it neither passed nor found a breach. Re-run once the database is answering.'
  )
}

/**
 * Read a gate RPC's precomputed result from public.gate_snapshots.
 *
 * Cadence is PER RPC and this function does not know it: the four rows written by
 * refresh_gate_snapshots() are refreshed every 20 min (3-59/20, widened from
 * 3-59/10 by the 2026-12-07 batch; read cron.job, not this comment),
 * while search_facets_parity_failures is hourly (99991796656726, because its probe
 * measures ~55 s per cron.job_run_details). So the log line below reports the caller's freshness LIMIT, which
 * is a fact it has, rather than a cadence it would have to guess.
 *
 * Returns a callRpc-shaped success ({ ok, status, body, data }) when the row
 * is under `maxAgeMin` old, or null when it is missing, stale, has never
 * succeeded, or the table does not exist yet. Callers fall back to the live RPC
 * on null, so a stopped
 * cron degrades to the old live behaviour, not to a pass.
 *
 * A failed refresh does NOT discard a fresh result. The refresh keeps the
 * previous good `result` and `computed_at` and only writes `last_error`, so
 * `computed_at` is always the time of the last SUCCESSFUL computation and the
 * age check alone bounds how old the gate's answer is. Until 2026-12-23 any
 * `last_error` forced the live call, so one failed attempt on a starved
 * instance sent every open PR onto an RPC that cannot fit the 8 s ceiling,
 * while a result computed minutes earlier sat unused.
 */
// gate_snapshots_refresh refreshes the stalest of five snapshots every 12 min
// (each ~hourly). The three the required gates read (release_gate_checks,
// tag_hygiene_stats, trust_safety_gate_status) also get
// gate_snapshots_refresh_required, stalest of three every 7 min (each ~20 min,
// 99991798024524), so a few missed runs stay inside this limit. Do not widen it:
// a stale snapshot falls back to the live RPC, it never passes.
export const SNAPSHOT_MAX_AGE_MIN = 90

export async function readGateSnapshot(base, key, rpc, maxAgeMin = SNAPSHOT_MAX_AGE_MIN) {
  const res = await callRpc(
    `${base}/rest/v1/gate_snapshots?rpc=eq.${encodeURIComponent(rpc)}&select=result,computed_at,last_error`,
    { headers: { apikey: key, Authorization: `Bearer ${key}` } },
  )
  const row = res.ok && Array.isArray(res.data) ? res.data[0] : null
  const shapeValid = rpc === 'tag_hygiene_stats'
    ? row?.result != null && typeof row.result === 'object' && !Array.isArray(row.result)
    : Array.isArray(row?.result)
  if (!row || !shapeValid || !row.computed_at) {
    console.warn(
      `⚠ ${rpc}: no usable snapshot (${row?.last_error ? `never refreshed successfully: ${row.last_error}` : res.ok ? 'missing or invalid data' : `HTTP ${res.status}`}) — calling it live.`,
    )
    return null
  }
  const ageMin = (Date.now() - Date.parse(row.computed_at)) / 60_000
  if (!(ageMin >= 0 && ageMin <= maxAgeMin)) {
    console.warn(
      `⚠ ${rpc}: snapshot is ${Math.round(ageMin)} min old (limit ${maxAgeMin})` +
        ' — calling it live. Check the gate_snapshots_refresh cron.',
    )
    return null
  }
  if (row.last_error) {
    console.warn(
      `⚠ ${rpc}: the latest refresh failed (${row.last_error}); using the last successful` +
        ` result, ${Math.round(ageMin)} min old. Check the gate_snapshots_refresh cron.`,
    )
  }
  console.log(`${rpc}: using the ${Math.round(ageMin)} min old snapshot (limit ${maxAgeMin} min).`)
  return { ok: true, status: 200, body: null, data: row.result }
}
