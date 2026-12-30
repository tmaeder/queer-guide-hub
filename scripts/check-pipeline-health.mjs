#!/usr/bin/env node
/**
 * Nightly pipeline health check.
 * Called by .github/workflows/pipeline-health.yml
 * Exit 1 if any enabled pipeline only failed (no completions) in last 24h.
 */

import { classifyParkedQueue } from './lib/geo-address-queue.mjs'
import { privacyRetentionProblems } from './lib/privacy-retention.mjs'
import { replicationSlotProblems, searchTriggerScopeProblems } from './lib/db-load-signals.mjs'
import { jobRuntimeProblems } from './lib/job-runtime-signals.mjs'
import { cityRecomputeProblems } from './lib/city-recompute-signals.mjs'
import { i18nWriteProblems } from './lib/i18n-write-signals.mjs'

// The admin review refreshes run every 3 hours (99991798048343; hourly before,
// 99991796979417). One missed tick plus the ~90 s run is tolerated; two missed
// ticks fail.
const ADMIN_REFRESH_MAX_AGE_S = 6 * 3600 + 600

const BASE = process.env.SUPABASE_URL
const KEY  = process.env.SUPABASE_SERVICE_ROLE_KEY

if (!BASE || !KEY) {
  console.warn('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY not set — skipping pipeline health check')
  process.exit(0)
}

const headers = { apikey: KEY, Authorization: `Bearer ${KEY}` }

// Health-signal snapshots (99991797618784). Many probes below take longer than
// PostgREST's 8 s ceiling on a loaded instance (pipeline_hygiene_stats ran >60 s
// on 2026-12-18), so ~30 of them answered HTTP 500 night after night and measured
// nothing. A cron refreshes those probes off-peak into health_signal_snapshots;
// for a bare-POST RPC with a fresh (<= SNAPSHOT_MAX_AGE_MS), successful snapshot,
// this shim returns the snapshot instead of calling live. Everything else, and any
// probe whose snapshot is missing, stale or failed, still calls live. The list of
// snapshotted probes is printed at the end, so a reader can tell which results
// were read live and which were read from a snapshot.
const SNAPSHOT_MAX_AGE_MS = Number(process.env.HEALTH_SNAPSHOT_MAX_AGE_MS ?? 8 * 3600_000)
const SNAPSHOTS = new Map()
const SNAPSHOT_USED = []
try {
  const r = await fetch(
    `${BASE}/rest/v1/health_signal_snapshots?ok=is.true&select=name,result,measured_at`,
    { headers },
  )
  if (r.ok) for (const s of await r.json()) SNAPSHOTS.set(s.name, s)
  else console.warn(`⚠ health_signal_snapshots → HTTP ${r.status}; every probe runs live`)
} catch (e) {
  console.warn(`⚠ health_signal_snapshots unreadable (${e.message}); every probe runs live`)
}
{
  const liveFetch = globalThis.fetch
  const rpcPrefix = `${BASE}/rest/v1/rpc/`
  globalThis.fetch = async (url, init) => {
    if (typeof url === 'string' && url.startsWith(rpcPrefix)) {
      const name = url.slice(rpcPrefix.length)
      const body = init?.body
      const bare = body === undefined || body === null || body === '' || body === '{}'
      const snap = SNAPSHOTS.get(name)
      if (bare && snap && /^[a-z0-9_]+$/.test(name)) {
        const age = Date.now() - Date.parse(snap.measured_at)
        if (age >= 0 && age <= SNAPSHOT_MAX_AGE_MS) {
          SNAPSHOT_USED.push(`${name} (${Math.round(age / 60000)} min old)`)
          return new Response(JSON.stringify(snap.result), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        }
      }
    }
    return liveFetch(url, init)
  }
}

const since24h  = new Date(Date.now() - 86400_000).toISOString()
const since7d   = new Date(Date.now() - 7 * 86400_000).toISOString()

// A 5xx here is usually a statement timeout on a loaded database (the 06:00
// nightly shares the hour with heavy crons), so it is retried once after a
// pause. A second failure still throws: callers decide what it means.
async function get(path) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${BASE}/rest/v1/${path}`, { headers })
    if (res.ok) return res.json()
    if (res.status >= 500 && attempt < 2) {
      await new Promise((r) => setTimeout(r, Number(process.env.PIPELINE_HEALTH_RETRY_MS ?? 5000)))
      continue
    }
    const shown = path.length > 160 ? `${path.slice(0, 160)}…` : path
    throw new Error(`${shown} → HTTP ${res.status}`)
  }
}

// Every section runs; the script exits ONCE, at the end.
//
// Until 2026-09-04 each check called `process.exit(1)` inline, so the FIRST
// failure hid every section after it. That is not a hypothetical cost — on
// 2026-09-03 and 09-04 the nightly died in section 2 on `marketplace-ingestion`
// only-failures, and sections 3-10 never ran. Section 10 is the circuit-breaker
// sentinel added on 2026-08-30 precisely to make a silently-dead source
// visible, and breaker state was exactly the diagnostic wanted during that
// incident. It reported nothing, two nights running.
//
// A fail-fast health check reports the first problem it happens to hit, not the
// state of the system — and the ordering of these sections is historical
// accident, not severity. So: record and continue. `FAILED` is set by every ✗
// branch and read once at the bottom.
//
// Sections whose LATER code would break or go vacuous after a failure use a
// labelled `break` instead (see `reindexDrain` and `substanceFreshness`), so
// "stop this section" survives without stopping the whole script.
let FAILED = false

// For a read whose section cannot continue without it. Until 2026-12-13 these
// reads used get() bare, and one 500 threw out of the top level: on the 06:03
// nightly that day an HTTP 500 on admin_automation_runs ended the script mid-
// run, so every later section never ran and the log showed 3 ✗ where the
// previous run had 33. A failed read is reported as a failed check (it
// measured nothing) and the section is skipped; the rest of the script runs.
async function getOrReport(path, what) {
  try {
    return await get(path)
  } catch (e) {
    console.error(`✗ ${what}: ${e.message} — measured nothing`)
    FAILED = true
    return null
  }
}

// One stream, so the log reads in the order it was written.
//
// `console.log` goes to stdout and `console.warn`/`console.error` to stderr, and
// GitHub buffers the two independently — so the summary line at the bottom
// surfaced ABOVE lines written before it. Measured on the 2026-09-05 prod run:
// the "every section above ran" line printed with two `· breaker OPEN` lines and
// a ✓ after it, which makes a true statement read as a false one.
//
// Failure is signalled by the exit code, not by the stream, so collapsing both
// onto stdout costs nothing and makes ordering deterministic.
console.warn = (...a) => console.log(...a)
console.error = (...a) => console.log(...a)

// §  cities_directory() is the anonymous /cities page, and it has a 3s ceiling
//    (2026-10-16, 99991792214562).
//
// `anon` carries its own `statement_timeout = 3s` (pg_roles.rolconfig), not the 8s
// `authenticated` and `authenticator` get. This RPC takes no arguments and aggregates
// the whole directory into one jsonb payload, so its cost tracks the corpus — and the
// corpus MOVES: 2,529 rows when 99991789855163 tuned it, 16,206 twenty-six days later,
// all of them legitimate (16,159 have an approved venue). It timed out for anonymous
// visitors at 2 calls in 3 before the venue-count index landed, and /cities renders an
// RPC failure as the "No cities found" empty state, so the failure is indistinguishable
// from a filter that matched nothing.
//
// A constant-factor fix therefore buys time rather than settling this, which is why
// there is a watcher at all. WHAT IS GATED IS THE PAYLOAD, NOT THE LATENCY: this runs
// from a GitHub runner as `service_role`, which has no statement_timeout, so an elapsed
// figure here carries that network and says nothing reliable about the 3s a browser
// meets. The payload and the row count are measurable from anywhere and they are what
// actually grew. Latency is reported and only warns.
{
  const t0 = Date.now()
  let res
  try {
    res = await fetch(`${BASE}/rest/v1/rpc/cities_directory`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: '{}',
    })
  } catch (err) {
    // A transport throw is "we could not look", which must never read as "nothing
    // found" — the gate-rpc lesson. Fail closed.
    console.error(`✗ cities_directory() could not be reached: ${err?.message ?? err}`)
    FAILED = true
  }

  if (res && !res.ok) {
    const body = await res.text().catch(() => '')
    console.error(
      `✗ cities_directory() returned HTTP ${res.status} ${body.slice(0, 300)} — this is the ` +
        'anonymous /cities directory; a 57014 here means it is over even the 8s ceiling.',
    )
    FAILED = true
  } else if (res) {
    const text = await res.text()
    const elapsed = Date.now() - t0
    const bytes = Buffer.byteLength(text)
    // The payload is the columnar `{countries, cols, rows}` envelope since
    // 99991792214568. Reading `.length` off it — which is what this did while the RPC
    // returned a bare array — yields `undefined` and reports a false "no rows", so the
    // gate would have failed on a healthy directory the moment the shape changed.
    let rows = null
    let countries = null
    let refreshedAt = null
    try {
      const parsed = JSON.parse(text)
      rows = Array.isArray(parsed?.rows) ? parsed.rows.length : null
      countries = Array.isArray(parsed?.countries) ? parsed.countries.length : null
      refreshedAt = parsed?.refreshed_at ?? null
    } catch {
      rows = null
    }

    // Served from a snapshot since 99991792753131 (cron `cities_directory_refresh`,
    // every 10 min). A dead refresher freezes the directory with no error anywhere, so
    // staleness is a hard fail. A missing key means the RPC fell back to the live
    // compute (no snapshot row) — the 3s-timeout path — which also fails.
    const ageMin = refreshedAt ? (Date.now() - Date.parse(refreshedAt)) / 60000 : null
    if (ageMin == null || Number.isNaN(ageMin)) {
      console.error(
        '✗ cities_directory() carries no refreshed_at — it is not serving the snapshot ' +
          '(api_private.cities_directory_snapshot empty?), so anon is back on the live 3s-risk path.',
      )
      FAILED = true
    } else if (ageMin > 120) {
      console.error(
        `✗ cities_directory snapshot is ${Math.round(ageMin)} min old (refresh is every 10 min). ` +
          'Check cron job cities_directory_refresh / admin_automations slug cities_directory_refresh.',
      )
      FAILED = true
    }

    // Reported BEFORE any verdict: zero rows and a 404 and a healthy directory would
    // otherwise all produce the same reassuring absence of a ✗.
    console.log(
      `· cities_directory: ${rows ?? '?'} rows, ${countries ?? '?'} countries, ` +
        `${(bytes / 1024 / 1024).toFixed(2)} MB, ${elapsed}ms (service_role)`,
    )

    if (!rows) {
      console.error(
        '✗ cities_directory() returned no rows. /cities renders that as "No cities found", ' +
          'so an empty directory looks exactly like a search that matched nothing.',
      )
      FAILED = true
    } else if (bytes > 6 * 1024 * 1024) {
      // RE-SIZED for the columnar payload (99991792214568). The old 12 MB was set
      // against 7,514 kB / 16,206 rows; at 179 bytes/row columnar it would not trip
      // until ~69k rows, which is a gate in name only. 6 MB is ~34k rows, a little over
      // 2x today's corpus — past that, string building alone puts the anon call back
      // over 3s however well the scans are indexed, and the remaining lever is
      // pagination, which needs search/facets/map moved server-side first. Hard fail
      // rather than a nudge, because by then the page is already broken for anon.
      console.error(
        `✗ cities_directory() payload is ${(bytes / 1024 / 1024).toFixed(1)} MB over ${rows} rows. ` +
          'The anon 3s ceiling cannot be held by indexing or by trimming further at this ' +
          'size; this needs the pagination 99991792214568 deferred.',
      )
      FAILED = true
    } else {
      console.log(`✓ cities_directory payload inside the 6 MB gate`)
      if (bytes > 4.5 * 1024 * 1024) {
        console.warn(
          `⚠ cities_directory payload is ${(bytes / 1024 / 1024).toFixed(1)} MB and the gate is 6 MB — ` +
            'the directory is growing into the ceiling again. Plan the pagination change.',
        )
      }
      if (elapsed > 2500) {
        console.warn(
          `⚠ cities_directory took ${elapsed}ms as service_role (no timeout). anon dies at 3000ms, ` +
            'and this measurement includes runner network — re-measure server-side before acting.',
        )
      }
    }
  }
}

// 1. Open alerts
const alerts = await getOrReport('pipeline_health_alerts?resolved_at=is.null&select=kind,subject,first_seen_at', 'open health alerts')
if (alerts === null) {
  // reported by getOrReport
} else if (alerts.length > 0) {
  console.warn(`⚠ ${alerts.length} open health alert(s):`)
  for (const a of alerts) console.warn(`  - [${a.kind}] ${a.subject} since ${a.first_seen_at}`)
} else {
  console.log('✓ No open health alerts')
}

// 2. Daily pipeline runs (last 24h)
dailyRuns: {
const runs24h = await getOrReport(`pipeline_runs?created_at=gte.${encodeURIComponent(since24h)}&select=pipeline_name,status`, 'pipeline runs (24h)')
if (runs24h === null) break dailyRuns
const completed24h = new Set(runs24h.filter(r => r.status === 'completed').map(r => r.pipeline_name))
const failed24h    = new Set(runs24h.filter(r => r.status === 'failed').map(r => r.pipeline_name))
const onlyFailed   = [...failed24h].filter(n => !completed24h.has(n))

console.log(`✓ Pipelines completed in last 24h: ${[...completed24h].join(', ') || 'none'}`)

if (onlyFailed.length > 0) {
  console.error(`✗ Pipelines with ONLY failures in last 24h: ${onlyFailed.join(', ')}`)
  FAILED = true
}

// 3. Daily pipelines — warn if missing from 24h window
const dailyExpected = [
  'news-ingestion', 'venue-ingestion-unified', 'events-ingestion-bulletproof',
  'marketplace-ingestion', 'personality-ingestion', 'hotel-ingestion-pipeline',
]
const missingDaily = dailyExpected.filter(n => runs24h.length > 0 && !completed24h.has(n) && !failed24h.has(n))
if (missingDaily.length > 0) {
  console.warn(`⚠ Daily pipelines with no runs in 24h: ${missingDaily.join(', ')}`)
}
}

// 4. Weekly pipelines (city, country, tags) — warn if no run in last 7 days
weeklyRuns: {
const runs7d = await getOrReport(`pipeline_runs?created_at=gte.${encodeURIComponent(since7d)}&select=pipeline_name,status`, 'pipeline runs (7d)')
if (runs7d === null) break weeklyRuns
const completed7d = new Set(runs7d.filter(r => r.status === 'completed').map(r => r.pipeline_name))
const weeklyExpected = ['city-ingestion', 'country-ingestion', 'tags-ingestion']
const missingWeekly = weeklyExpected.filter(n => !completed7d.has(n))
if (missingWeekly.length > 0) {
  console.warn(`⚠ Weekly pipelines with no completed run in 7 days: ${missingWeekly.join(', ')}`)
} else {
  console.log(`✓ Weekly pipelines completed in last 7 days: ${weeklyExpected.join(', ')}`)
}
}

// 4a. Foursquare free-data health. The API budget is a hard zero-spend guard;
// OS snapshot/delta state is reported separately so a bulk sync can fail
// without being mistaken for a healthy but empty dataset.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/foursquare_data_health`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!res.ok) {
    console.warn(`⚠ foursquare_data_health → HTTP ${res.status} (RPC missing? migration 20261001035336)`)
    console.warn('  This check measured NOTHING — it did not pass.')
  } else {
    const sig = (await res.json()) ?? {}
    const budget = sig.api_budget ?? {}
    const limit = Number(budget.call_limit ?? -1)
    const margin = Number(budget.safety_margin ?? -1)
    const spent = Number(budget.calls_used ?? -1)
    const remaining = Number(budget.remaining ?? -1)
    if ([limit, margin, spent, remaining].some((value) => value < 0)) {
      console.error('✗ foursquare_data_health returned an invalid API budget — the probe is broken')
      FAILED = true
    } else if (spent > Math.max(limit - margin, 0)) {
      console.error(`✗ Foursquare API free-tier guard breached: ${spent}/${limit} calls, margin ${margin}`)
      FAILED = true
    } else {
      console.log(`✓ Foursquare API free budget: ${remaining} calls remain (${spent}/${limit}, margin ${margin})`)
    }

    const streams = Array.isArray(sig.sync_streams) ? sig.sync_streams : []
    const failedStreams = streams.filter((stream) => stream.status === 'failed')
    if (failedStreams.length > 0) {
      console.error(`✗ Foursquare OS stream failure(s): ${failedStreams.map((stream) => stream.stream_key).join(', ')}`)
      FAILED = true
    } else if (streams.length === 0) {
      console.warn('⚠ Foursquare OS has no recorded category/snapshot/delta sync yet')
    } else {
      console.log(`✓ Foursquare OS sync state: ${streams.map((stream) => `${stream.stream_key}=${stream.status}`).join(', ')}`)
      const stale = streams.filter((stream) => {
        const success = Date.parse(stream.last_success_at ?? '')
        return !Number.isFinite(success) || Date.now() - success > 45 * 86400_000
      })
      if (stale.length > 0) {
        console.error(`✗ Foursquare OS stale stream(s) (>45d): ${stale.map((stream) => stream.stream_key).join(', ')}`)
        FAILED = true
      }
    }

    const unsafePublished = Number(sig.unsafe_published_discoveries ?? -1)
    if (unsafePublished < 0) {
      console.error('✗ Foursquare health is missing unsafe_published_discoveries — closeout migration not applied')
      FAILED = true
    } else if (unsafePublished > 0) {
      console.error(`✗ ${unsafePublished} Foursquare-only discoveries are published without independent review`)
      FAILED = true
    } else {
      console.log(`✓ Foursquare publication gate: 0 unsafe provider-only discoveries`)
    }
  }
}

// 5. Cron + staging hygiene (P0 simplification guards, 2026-07-26)
const hygieneRes = await fetch(`${BASE}/rest/v1/rpc/pipeline_hygiene_stats`, {
  method: 'POST',
  headers: { ...headers, 'Content-Type': 'application/json' },
  body: '{}',
})
if (!hygieneRes.ok) {
  console.warn(`⚠ pipeline_hygiene_stats → HTTP ${hygieneRes.status} (RPC missing?)`)
} else {
  const hygiene = await hygieneRes.json()
  const legacy = hygiene.legacy_cron_jobs ?? []
  if (legacy.length > 0) {
    console.error(`✗ Legacy pipeline crons resurrected: ${legacy.join(', ')}`)
    FAILED = true
  }
  if ((hygiene.i18n_percombo_cron_count ?? 0) > 0) {
    console.error(`✗ Per-combo i18n crons re-appeared (${hygiene.i18n_percombo_cron_count}) — the i18n_translation_dispatch job replaced them`)
    FAILED = true
  }
  const pending = hygiene.staging_pending_review ?? 0
  if (pending > 5000) {
    console.error(`✗ ingestion_staging pending_review backlog at ${pending} (limit 5000) — auto-triage sweeps are falling behind`)
    FAILED = true
  }
  const unregistered = hygiene.unregistered_cron_jobs ?? []
  if (unregistered.length > 0) {
    console.error(`✗ Cron jobs with no admin_automations registry row: ${unregistered.join(', ')} — register them (P1 registry-of-record policy)`)
    FAILED = true
  }
  // Starved-path sentinel (overhaul P2): rows stuck mid-pipeline >48h. Live
  // baseline at introduction was ~2.8k (news ~1.9k, marketplace ~0.9k, oldest
  // from June) — thresholds sit above that so only NEW starvation fails.
  const stale = hygiene.stale_pending_by_entity ?? {}
  const staleTotal = Object.values(stale).reduce((a, b) => a + Number(b), 0)
  const staleWorst = Object.entries(stale).sort((a, b) => Number(b[1]) - Number(a[1]))[0]

  // Unreachable NEWS rows (2026-09-02). stale_pending_by_entity counts rows but
  // cannot say whether they are queued or DEAD, and that ambiguity is why this
  // hid: for months the number read as "the drain is behind" while the rows
  // could never move again. staging_unreachable_stats() applies the consumers'
  // own selectors, so it answers the question the count cannot.
  //
  // News-only on purpose: enrichment_status is read by exactly one commit RPC
  // (news_commit_staging_batch), so advancing it strands news and nothing else.
  // Applying the same test to every entity type reported 406 venue/marketplace
  // rows legitimately queued for HUMAN review as "unreachable". See the header
  // of 20261206100100 for the full measurement.
  //
  // recent_24h is a ZERO-INVARIANT and is checked before the stale thresholds
  // because it is the actionable half: it counts only rows stranded in the last
  // day, so it does not decay as the backlog ages and cannot be satisfied by
  // waiting. A historical backlog is a cleanup decision; a non-zero recent_24h
  // means a writer is stranding rows right now.
  let unreachable = null
  const unreachRes = await fetch(`${BASE}/rest/v1/rpc/staging_unreachable_stats`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!unreachRes.ok) {
    console.warn(`⚠ staging_unreachable_stats → HTTP ${unreachRes.status} (RPC missing? migration 20261206100100)`)
  } else {
    unreachable = await unreachRes.json()
    const recent = Number(unreachable.recent_24h ?? 0)
    const total = Number(unreachable.total ?? 0)
    if (recent > 0) {
      console.error(
        `✗ Staging stranding ACTIVE: ${recent} news row(s) became unreachable in the last 24h. ` +
        `A news row is unreachable when disposition=pending and enrichment_status='completed' ` +
        `with a quality_score but no quality_status — scored by pipeline-quality-score, never ` +
        `seen by pipeline-quality-enhance, the only caller of news_commit_staging_batch for an ` +
        `orphan row. Historical total ${total}. ` +
        `Prime suspect: a stage advancing enrichment_status on a row it did not enrich ` +
        `(see supabase/functions/_shared/quality-score-gating.ts).`,
      )
      FAILED = true
    }
    if (total > 0) {
      console.warn(
        `⚠ ${total} unreachable news staging row(s) remain from before the fix ` +
        `(oldest ${unreachable.oldest_created_at}) — ` +
        `cleanup decision, not a live regression (recent_24h=0).`,
      )
    } else {
      console.log('✓ No unreachable news staging rows')
    }
  }

  // Context for the count-based thresholds below: how much of the stale number
  // is dead rather than merely slow. Without it the two are indistinguishable.
  const deadNote = unreachable ? ` — ${unreachable.total} of these are UNREACHABLE news rows` : ''
  if ((staleWorst && Number(staleWorst[1]) > 5000) || staleTotal > 10000) {
    console.error(`✗ Staging starvation: ${staleTotal} rows pending >48h (${JSON.stringify(stale)})${deadNote} — a drain/fill path is dead`)
    FAILED = true
  }
  if (staleTotal > 3500) {
    console.warn(`⚠ Staging stale-pending rising: ${staleTotal} rows >48h (${JSON.stringify(stale)})${deadNote}`)
  }
  // Human decisions the pipeline threw away (2026-08-22). A row that is
  // disposition=pending AND review_status=approved AND ai_validation_status
  // <> approved is stuck by definition: every stage from dedup to commit reads
  // ai_validation_status, so nothing will ever look at it again. There is no
  // baseline allowance — trg_staging_human_approval_clears_validation makes the
  // state unreachable, so a single row means a writer bypassed the trigger (an
  // INSERT, or a hard validator rejection nobody may auto-override).
  //
  // Deliberately NOT folded into the stale_pending thresholds above: 14 event
  // rows sat under that 3,500-row warn floor for 40 days.
  const stranded = hygiene.stranded_human_approved ?? {}
  const strandedTotal = Object.values(stranded).reduce((a, b) => a + Number(b), 0)
  if (strandedTotal > 0) {
    console.error(`✗ ${strandedTotal} staging row(s) approved by a human but blocked from every downstream stage (${JSON.stringify(stranded)})`)
    console.error('  They read ai_validation_status <> approved while review_status = approved.')
    console.error('  Find the writer that set review_status without an UPDATE the promotion trigger can see.')
    FAILED = true
  }
  // Accessibility contradictions (2026-08-30). An entity asserting both halves
  // of a pair — "wheelchair accessible" AND "not wheelchair accessible" — is
  // publishing a claim that strands a disabled person at a door either way.
  //
  // ZERO TOLERANCE, NO BASELINE, deliberately its own key rather than folded
  // into a broader quality count. Same reasoning as stranded_human_approved
  // directly above: 14 rows hid under a 3,500-row warn floor for 40 days, and
  // this corpus is smaller still, so any threshold at all would hide it.
  //
  // trg_venues_accessibility_resolve / trg_events_accessibility_resolve make
  // this state unreachable through INSERT and UPDATE, so a non-zero count is
  // never "some drift" — it is a writer that got around the trigger.
  //
  // The ABSENT key is reported separately from a zero count. Defaulting a
  // missing key to {} would make an undeployed sentinel indistinguishable from
  // a clean corpus — "no rows found" and "nobody looked" must never read the
  // same, which is the whole lesson of this file.
  const contradictions = hygiene.accessibility_contradictions
  if (contradictions === undefined) {
    console.warn('⚠ pipeline_hygiene_stats has no accessibility_contradictions key —')
    console.warn('  20261201100000 is not applied, so this check measured NOTHING (it did not pass).')
  }
  const contradictionTotal = Object.values(contradictions ?? {}).reduce((a, b) => a + Number(b), 0)
  if (contradictionTotal > 0) {
    console.error(`✗ ${contradictionTotal} entity/entities assert both halves of an accessibility pair (${JSON.stringify(contradictions)})`)
    console.error('  e.g. wheelchair-accessible AND not-wheelchair-accessible on one row.')
    console.error('  The BEFORE triggers make this unreachable, so a writer bypassed them —')
    console.error('  check for a COPY, a disabled trigger, or a new table with the column and no guard.')
    console.error('  Resolve with: UPDATE <t> SET accessibility_attributes = accessibility_attributes WHERE ...')
    FAILED = true
  }
  // City duplication (2026-08-25). Every unique key on `cities` keys on the
  // string, so exact-name duplicates are already impossible — measured 0 groups
  // over 5,552 live rows — and the class that survives is "same place, different
  // string": Kapstadt beside Cape Town, Teheran beside Tehran. Nothing counted
  // it before this block, so a writer that starts minting exonyms again was
  // invisible.
  //
  // Baselines are the live values at introduction. near_pairs FAILS on growth
  // rather than on an absolute number, because the standing 196 are existing
  // work for the coordinate sweep arm and clearing them is a separate,
  // human-reviewed job — what must never happen is the number going UP.
  const city = hygiene.city_dup_signals ?? {}
  const CITY_NEAR_PAIR_BASELINE = 196
  const nearPairs = Number(city.near_pairs ?? 0)
  if (nearPairs > CITY_NEAR_PAIR_BASELINE) {
    console.error(`✗ City near-duplicate pairs rose to ${nearPairs} (baseline ${CITY_NEAR_PAIR_BASELINE})`)
    console.error('  A path is creating cities without going through city_resolve_or_create.')
    console.error('  Check the five writers: backfill-venue-cities, resolve-or-create-city,')
    console.error('  venue-import-helpers, commit_city_staging_item, useCMSEditor.')
    FAILED = true
  }
  // The queue is the sink for every refusal. A refusal nobody drains is a
  // silent loss, which is the exact failure refusing exists to prevent — so
  // this is about the drain being ALIVE, not about the depth. Phrased as
  // depth AND age together: a real import burst is legitimately deep for a
  // few minutes; a dead drain is deep and old.
  const qPending = Number(city.resolve_queue_pending ?? 0)
  const qOldestH = Number(city.resolve_queue_oldest_pending_hours ?? 0)
  if (qPending > 50 && qOldestH > 48) {
    console.error(`✗ city_resolve_queue: ${qPending} pending, oldest ${qOldestH}h — the drain is dead`)
    console.error('  Expected job: city_resolve_drain (*/15). Check admin_automations.enabled and cron.job.')
    FAILED = true
  }
  // Parked rows: the dead-drain check above only asks whether the drain RUNS.
  // 1,624 venue rows parked for months behind one cause (the producer dropped
  // the country) while the drain ran every 15 minutes and read healthy. Warn on
  // any parked rows, grouped by reason, so one dominant cause is visible.
  {
    const res = await fetch(
      `${BASE}/rest/v1/city_resolve_queue?state=eq.data_unavailable&select=requester,last_error&limit=5000`,
      { headers },
    )
    if (!res.ok) {
      console.warn(`⚠ city_resolve_queue parked rows unreadable → HTTP ${res.status}`)
    } else {
      const rows = await res.json()
      if (rows.length > 25) {
        const byReason = {}
        for (const r of rows) {
          const k = `${r.requester ?? 'personality'}:${r.last_error ?? '?'}`
          byReason[k] = (byReason[k] ?? 0) + 1
        }
        const top = Object.entries(byReason).sort((a, b) => b[1] - a[1]).slice(0, 5)
        console.warn(`⚠ city_resolve_queue: ${rows.length} rows parked as data_unavailable`)
        for (const [k, n] of top) console.warn(`    ${n}  ${k}`)
        console.warn('  Review at /admin/geography → Unresolved city names. A single dominant reason usually means the producer, not the places.')
      } else {
        console.log(`✓ city_resolve_queue: ${rows.length} parked rows`)
      }
    }
  }
  // Warnings only: these are the machinery that makes prevention structural,
  // and they improve over nights, not over one CI run. A stall is worth saying
  // out loud — city-factual-backfill once filled nothing for 36 days without
  // anything going red.
  const qidPct = Number(city.qid_coverage_pct ?? 0)
  if (qidPct < 51) {
    console.warn(`⚠ City Wikidata coverage fell to ${qidPct}% (was 51% at baseline) — city_qid_gap_link may be stalled`)
  }
  if (Number(city.alias_rows ?? 0) <= 386 && Number(city.cities_without_aliases ?? 0) > 0) {
    console.warn(`⚠ city_aliases still at ${city.alias_rows} rows with ${city.cities_without_aliases} cities uncovered — city_alias_harvest has not run`)
  }
  console.log(`✓ Cron hygiene clean (${hygiene.cron_total} active jobs); staging pending_review=${pending}, stale_pending=${staleTotal}`)
  console.log(`✓ City dup signals: near_pairs=${nearPairs}, qid=${qidPct}%, aliases=${city.alias_rows}, queue=${qPending}`)
  if (contradictions !== undefined) {
    console.log('✓ Accessibility contradictions: 0 (zero-tolerance, no baseline)')
  }
}

// § Every city writer goes through city_resolve_or_create
//
//     20261001100300 routed commit_city_staging_item through the shared
//     identity ladder; 20261001110000 restated the whole body to add two
//     capital columns and silently reverted it, leaving a three-arm probe with
//     no QID arm, no alias arm, no proximity refusal and no evidence gate --
//     while the function's COMMENT went on claiming the routing was there.
//     The `near_pairs` check above measures the CONSEQUENCE (duplicates
//     arriving) and did not move: live 107 against a 196 baseline. This block
//     measures the CAUSE, which is the only thing that fails fast.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/city_writer_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  // 404 = the migration has not landed yet. The nightly run checks out `main`
  // and calls the LIVE backend, so in the window between a merged script and an
  // applied migration a hard fail would go red for something that is not a
  // defect. Every other non-ok status IS a broken probe and must fail.
  if (res.status === 404) {
    console.warn('⚠ city_writer_signals → HTTP 404 — city-writer sentinel NOT DEPLOYED (migration 99991790172641). This is absence of a check, not absence of defects.')
  } else if (!res.ok) {
    const detail = (await res.text()).slice(0, 200)
    console.error(`✗ city_writer_signals → HTTP ${res.status} — the gate could not run. A broken probe must not read as a clean corpus. ${detail}`)
    FAILED = true
  } else {
    const cw = (await res.json()) ?? {}
    const scanned = Number(cw.functions_scanned ?? 0)
    const inserters = Number(cw.inserters ?? 0)
    if (!('offender_count' in cw)) {
      console.error("✗ city_writer_signals has no 'offender_count' key — that check measured NOTHING")
      FAILED = true
    } else if (scanned < 100) {
      // Coverage before verdict: zero offenders over a scan that matched
      // nothing is vacuous, not clean.
      console.error(`✗ city_writer_signals scanned only ${scanned} functions — it is measuring nothing, not passing`)
      FAILED = true
    } else if (inserters < 1) {
      // Positive control. The pattern must still FIND the one sanctioned
      // inserter; a regex that matches nothing reports zero offenders.
      console.error('✗ city_writer_signals found no city inserters at all — the pattern matches nothing')
      FAILED = true
    } else if (Number(cw.offender_count ?? 0) > 0) {
      const named = Array.isArray(cw.offenders) ? cw.offenders.join(', ') : ''
      console.error(`✗ ${cw.offender_count} function(s) INSERT into cities without city_resolve_or_create: ${named}`)
      console.error('  That bypasses the alias arm (the exonym catcher), the QID arm, the geo-proximity refusal and the evidence gate.')
      console.error('  Do NOT add a local name probe to silence this: the ladder exists so the arms cannot drift apart per writer.')
      FAILED = true
    } else {
      console.log(`✓ every city writer routes through city_resolve_or_create (${scanned} functions scanned, ${inserters} inserter)`)
    }
  }
}

// § Districts and administrative areas filed as cities
//
//     `cities` has no place-class column, so a Stadtteil filed as a city is
//     indistinguishable from a city. Measured over a random sample of 48 live,
//     indexable, QID-bearing, venue-bearing rows: NINE are not an ordinary city
//     — Kensington ("area of London", 15 venues), Greenwich, Croydon, Amber
//     Valley ("non-metropolitan district"), Dihlabeng ("local municipality"),
//     City of Nottingham ("unitary authority area").
//
//     This REPORTS and never acts: demoting a live indexable page with venues
//     on it cannot be undone per row, so the backlog is hand work and only
//     GROWTH gates. A new indexable district means a writer minted one.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/city_place_class_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (res.status === 404) {
    console.warn('⚠ city_place_class_signals → HTTP 404 — place-class probe NOT DEPLOYED (migration 99991790173993). This is absence of a check, not absence of defects.')
  } else if (!res.ok) {
    const detail = (await res.text()).slice(0, 200)
    console.error(`✗ city_place_class_signals → HTTP ${res.status} — the gate could not run. A broken probe must not read as a clean corpus. ${detail}`)
    FAILED = true
  } else {
    const pc = (await res.json()) ?? {}
    const liveQid = Number(pc.live_qid_rows ?? 0)
    const probed = Number(pc.probe_rows ?? 0)
    const judged = Number(pc.judged_rows ?? 0)
    const sub = Number(pc.subdivision ?? 0)
    const adm = Number(pc.admin_area ?? 0)
    const idxSub = Number(pc.indexable_subdivision ?? 0)
    const idxAdm = Number(pc.indexable_admin_area ?? 0)
    // DELIBERATELY NO GROWTH GATE YET, and the reason is that a baseline has
    // to be MEASURED. At introduction the probe carries only the two dozen
    // seeded entities, so the live subdivision/admin counts are 1 and 3 — a
    // gate built on those goes red the moment the probe is filled, for a
    // backlog that was always there, and a rule that is red on arrival is one
    // people scroll past. Once the corpus is fully probed, record the real
    // numbers here and gate on growth; until then the counts WARN.
    //
    // The cause is gated regardless: `city_writer_signals` above fails the
    // moment a writer stops going through city_resolve_or_create, which is the
    // mechanism by which a district would be minted as a city.
    if (!('subdivision' in pc)) {
      console.error("✗ city_place_class_signals has no 'subdivision' key — that check measured NOTHING")
      FAILED = true
    } else if (liveQid < 100) {
      console.error(`✗ city_place_class_signals sees only ${liveQid} live QID-bearing cities — it is measuring nothing`)
      FAILED = true
    } else if (probed === 0) {
      // Coverage before verdict: zero districts over an unprobed corpus is
      // vacuous, not clean.
      console.error('✗ city_place_class_probe is EMPTY — the district check measured NOTHING. Run scripts/data-quality/probe-city-place-class.mjs')
      FAILED = true
    } else {
      if (judged < liveQid) {
        console.warn(`⚠ place-class coverage ${judged}/${liveQid} cities — run scripts/data-quality/probe-city-place-class.mjs`)
      }
      if (sub > 0 || adm > 0) {
        console.warn(`⚠ ${sub} district and ${adm} administrative-area rows are filed as cities (${idxSub}+${idxAdm} indexable) — work list: public.city_place_class_review`)
      }
      const unknown = Array.isArray(pc.unrecognised_classes) ? pc.unrecognised_classes.length : 0
      if (unknown > 0) {
        console.warn(`⚠ ${unknown} unrecognised Wikidata class label(s) — a vocabulary gap, named in city_place_class_signals().unrecognised_classes`)
      }
      console.log(`✓ Place classes: ${judged}/${liveQid} judged, subdivision=${sub}, admin_area=${adm}, undetermined=${pc.undetermined ?? 0}`)
    }
  }
}

// Dead gaycities S3 image urls (2026-09-09). The gaycities-featured-images-
// production.s3.amazonaws.com bucket lost its public-read policy and 403s
// for every key, so a url pointing at it renders Chrome's torn-page glyph
// rather than the on-brand fallback. `dead_gaycities_image_signals()` is a
// STANDALONE RPC (not a pipeline_hygiene_stats key) for the same reason
// event_dup_signals/venue_dup_signals are standalone below: that function is
// a ~150-line CREATE OR REPLACE and adding a key means restating every other
// one by hand — a merge-collision surface.
//
// THIS BLOCK IS TOP LEVEL ON PURPOSE. It was first written inside the
// pipeline_hygiene_stats else-block, and that fetch only WARNS when it fails —
// so an outage of an UNRELATED rpc silently skipped this check entirely. That
// is the same "nobody looked reads as clean" failure this block's own probe
// guard exists to prevent, one level up. Do not nest it again.
//
// WARN while the count falls, FAIL only when it is non-zero with nothing
// draining it — a hard fail on any non-zero count would red every open PR
// for the duration of the drain (migration 20370601100000 arms and proves
// one batch; scripts/data-quality/strip-dead-gaycities-images.mjs drains
// the rest out-of-band).
//
// A FAILED PROBE IS REPORTED, NEVER SWALLOWED: an unreachable RPC must not
// read the same as a clean corpus.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/dead_gaycities_image_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!res.ok) {
    console.warn(`⚠ dead_gaycities_image_signals → HTTP ${res.status} (RPC missing? migration 20370601100000)`)
    console.warn('  This check measured NOTHING — it did not pass.')
  } else {
    const sig = (await res.json()) ?? {}
    const remaining = Number(sig?.remaining ?? -1)
    if (remaining < 0) {
      console.error('✗ dead_gaycities_image_signals returned no `remaining` — the probe is broken')
      FAILED = true
    } else if (remaining > 0) {
      console.warn(`⚠ ${remaining} events still hold a dead gaycities S3 image url`)
      console.warn('  Drain with: node scripts/data-quality/strip-dead-gaycities-images.mjs')
      console.warn('  The producer is sealed in scraper/src/sources/gaycities/lib.ts (DEAD_IMAGE_HOSTS),')
      console.warn('  so this should fall to 0 and stay there. If it is RISING, that filter was bypassed.')
    } else {
      console.log('✓ Dead gaycities image urls: 0')
    }
    // These three are 0 today. Non-zero means a NEW producer reached a
    // surface the events repair never covered, which is worth a hard look.
    const spread = ['events_logo_url', 'venues_images', 'venues_logo_url']
      .filter((k) => Number(sig?.[k] ?? 0) > 0)
    if (spread.length) {
      console.error(`✗ dead gaycities urls appeared on ${spread.join(', ')} — a new producer, not the known cohort`)
      FAILED = true
    }
  }
}

// 4a-bis. Staging rows the DAG structurally cannot see (2026-09-13).
//
//     A row inserted into ingestion_staging outside a DAG run carries
//     pipeline_run_id IS NULL, and validate/deduplicate/review-gate/commit all
//     filter `.eq('pipeline_run_id', <run>)` when the executor passes one.
//     `.eq()` never matches NULL, so those four stages are blind to it;
//     quality-score is the lone stage without the filter. Measured: 929
//     personality rows sat pending for 24 days with ZERO ingestion_events while
//     the nightly personality-ingestion DAG reported completed /
//     items_succeeded=979 every night.
//
//     stale_pending_by_entity SAW those 929 the whole time and could not
//     surface them: the thresholds above fail at 5,000 for one entity or 10,000
//     total and warn at 3,500 — a bar the news backlog keeps permanently lit, so
//     the nightly warning carried no actionable signal. Same shape as the 14
//     stranded_human_approved rows that hid under that floor for 40 days.
//
//     So this measures a STRUCTURAL property, not a depth: are there stale
//     orphans, and has ANY of them advanced a stage in 24h? A backlog with a
//     working dual-mode drain is throughput and only warns; a backlog with no
//     consumer at all is the bug and hard-fails. The evidence is
//     ingestion_events, NOT ingestion_staging.updated_at — the 2026-09-13
//     visibility repair touched all 929 rows, so updated_at reads "recently
//     touched" for a cohort nothing has ever processed.
//
//     Not folded into stale_pending_by_entity's thresholds, and top level on
//     purpose (see the gaycities block above — nesting a check inside another
//     probe's else-block lets an unrelated outage skip it silently).
{
  const res = await fetch(`${BASE}/rest/v1/rpc/staging_orphan_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!res.ok) {
    console.warn(`⚠ staging_orphan_signals → HTTP ${res.status} (RPC missing? migration 50000101100000)`)
    console.warn('  This check measured NOTHING — it did not pass.')
  } else {
    const sig = (await res.json()) ?? {}
    // An absent key must never read as a clean corpus.
    if (sig?.probe_ok !== true || !Array.isArray(sig?.unconsumed_targets)) {
      console.error('✗ staging_orphan_signals returned no probe_ok/unconsumed_targets — the probe is broken')
      FAILED = true
    } else {
      const counts = sig.orphan_rows_by_target ?? {}
      const ages = sig.oldest_orphan_days ?? {}
      if (sig.unconsumed_targets.length > 0) {
        const detail = sig.unconsumed_targets
          .map((t) => `${t}=${counts[t] ?? '?'} rows, oldest ${ages[t] ?? '?'}d`)
          .join('; ')
        console.error(`✗ Staging orphans with NO consumer: ${detail}`)
        console.error('  These rows have pipeline_run_id IS NULL, so the DAG cannot see them, AND')
        console.error('  not one advanced a stage in 24h — no dual-mode drain is running for them.')
        console.error('  Fix: register+enable <entity>_drain_{validate,dedup,review,commit} the way')
        console.error('  ev_drain_*/vn_drain_*/mp_drain_* already are. Do NOT raise a depth threshold.')
        FAILED = true
      } else if (Object.keys(counts).length > 0) {
        console.warn(`⚠ Staging orphans draining: ${JSON.stringify(counts)} (a drain IS advancing them)`)
      } else {
        console.log('✓ Staging orphans with no consumer: 0')
      }
    }
  }
}

// 4b. Event dedup health (2027-05-02). There was no check here at all: the dedup
//     section above is city-only, so the event auto arms matched ZERO pairs for
//     eleven days — nightly sweep green, consecutive_failures=0, 645 merges then
//     nothing — while 84 pairs aged in the review queue and nothing said so.
//
//     Read the boundary honestly. A blocked engine is detectable and hard-fails; a
//     BLIND one (arms mis-specified, would_merge=0 because nothing matches) is not,
//     and the first draft of this check would have missed the incident for exactly
//     that reason. The rotting-backlog warning is the part that would have surfaced
//     it, and it is a warning because a deep queue mid-import is legitimate.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/event_dup_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!res.ok) {
    console.warn(`⚠ event_dup_signals → HTTP ${res.status} (RPC missing? migration 20270822093816)`)
    console.warn('  This check measured NOTHING — it did not pass.')
  } else {
    const ev = (await res.json()) ?? {}
    const wouldMerge = ev.would_merge
    const merges7 = Number(ev.merges_last_7d ?? 0)
    const openPairs = Number(ev.open_pairs ?? 0)
    const oldestH = Number(ev.oldest_open_pair_hours ?? 0)

    // "Could not look" must never read as "looked and found none".
    if (ev.dry_run_error) {
      console.error(`✗ event dedup dry run failed: ${ev.dry_run_error}`)
      console.error('  run_dedup_truth_sweep(event, dry_run) is the probe; it is broken, so nothing below was measured.')
      FAILED = true
    } else if (wouldMerge === null || wouldMerge === undefined) {
      console.error('✗ event_dup_signals returned no would_merge and no error — the probe is broken')
      FAILED = true
    } else if (Number(wouldMerge) > 0 && merges7 === 0) {
      console.error(`✗ Event dedup sees ${wouldMerge} auto-eligible pair(s) and has merged none in 7 days`)
      console.error('  The sweep is running but not merging: check admin_automations dedup_truth_sweep')
      console.error('  conditions.mode is "full" (queue_only merges nothing), and that merge_entities')
      console.error('  is not throwing — the loop counts a failed merge as "skipped", silently.')
      FAILED = true
    }

    // An auto-eligible pair sitting in the review queue means the merge branch never
    // reached it. In mode=full this should be structurally impossible.
    const stuckAuto = Number(ev.open_auto_eligible ?? 0)
    if (stuckAuto > 0) {
      console.error(`✗ ${stuckAuto} auto-eligible event pair(s) stuck in dedup_review_queue`)
      console.error('  Either the merge cap is biting every run, or mode is not "full".')
      FAILED = true
    }

    // 20270822093614 retired the 06:15 legacy merger because it honours no human
    // rejection. If it is back, a rejected pair can be merged anyway.
    if (ev.legacy_sweep_scheduled === true) {
      console.error('✗ cron job event_dedup_sweep is scheduled again — it was retired in 20270822093614')
      console.error('  It merges without a review queue and with NO memory of rejected pairs.')
      console.error('  Disable the admin_automations row first, then unschedule.')
      FAILED = true
    }

    // Warning: the backlog. This is the signal that would have caught the original
    // incident, and it needs a human rather than a red build.
    if (openPairs > 60 && oldestH > 336) {
      console.warn(`⚠ Event dedup review backlog: ${openPairs} open pairs, oldest ${oldestH}h (>14d)`)
      console.warn('  Nobody is draining /admin/inbox?queue=dedup-review, or the arms are mis-specified')
      console.warn('  and are queueing pairs that should auto-merge. Read a sample before tuning anything.')
    }
    console.log(
      `✓ Event dup signals: would_merge=${wouldMerge}, would_queue=${ev.would_queue}, ` +
      `merges_7d=${merges7}, open=${openPairs} (oldest ${oldestH}h)`,
    )
  }
}

// 4b-ii. A city row whose own content says it is in a different country (2026-09-06).
//
//     Two instances surfaced on one day, both found only because someone happened to
//     look. `Zurich` was filed under the United States while holding ten events all
//     stamped country='CH', venues on Zürich streets, and Pink Apple — Zürich's LGBT
//     film festival — rendering at Zurich, KANSAS coordinates. `Łódź` was filed under
//     UKRAINE, carrying Łódź's population on Lutsk's coordinates.
//
//     The Zurich row had already been merged once by an admin and un-merged four days
//     later, after which it silently re-accumulated ten Swiss events over five weeks
//     with nothing reporting it. The repair is cheap; the DETECTION is what was
//     missing, because a wrong-country city is indistinguishable from a correct one
//     until you read its content.
//
//     UNANIMITY is the discriminator. 7 cities have SOME disagreement and only 1 has
//     a unanimous one — the other 6 are same-name collisions affecting part of their
//     content (Santa Fe/Argentina holds US events; the city row itself is fine) or
//     `events.country` holding a state code ("SA", "MN") rather than ISO-2, which
//     CLAUDE.md already documents. An `any`-based rule would report those forever.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/city_country_contradictions`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!res.ok) {
    console.warn(`⚠ city_country_contradictions → HTTP ${res.status} (RPC missing? migration 20330217141742)`)
    console.warn('  This check measured NOTHING — it did not pass.')
  } else {
    const rows = (await res.json()) ?? []
    if (!Array.isArray(rows)) {
      console.error('✗ city_country_contradictions returned a non-array — the probe is broken')
      FAILED = true
    } else {
      // Split threshold: one dissenting event is thin evidence a typo could produce,
      // so it warns. Calibrated on the two known instances — Zurich was 10/10 and
      // would have hard-failed for five weeks; Łódź was 1/1 and warns.
      const hard = rows.filter((r) => Number(r.contradicting ?? 0) >= 3)
      const soft = rows.filter((r) => Number(r.contradicting ?? 0) < 3)
      for (const r of hard) {
        console.error(
          `✗ ${r.city_name} (/city/${r.city_slug}) is filed under ${r.city_country_code}, but all ` +
          `${r.contradicting} of its events say ${(r.event_country_codes ?? []).join('/')}`,
        )
        console.error('  Either the city row is in the wrong country, or it is a duplicate of the real one.')
        console.error('  Repair with merge_cities(keep, drop, p_confirm_cross_country => true) — and check')
        console.error('  city_merge_audit FIRST: this pair may have been merged and deliberately un-merged before.')
        FAILED = true
      }
      for (const r of soft) {
        console.warn(
          `⚠ ${r.city_name} (/city/${r.city_slug}) filed under ${r.city_country_code}, its ` +
          `${r.contradicting} event(s) say ${(r.event_country_codes ?? []).join('/')}`,
        )
      }
      if (rows.length === 0) console.log('✓ No city contradicts its own content\'s country')
    }
  }
}

// 4b-bis. The same question asked of the COORDINATES rather than the content
//     (2026-09-13). The check above derives a city's true country from its events,
//     so a row with no events can never contradict itself — and that is precisely
//     the cohort that was wrong: 27 content-less `personality-birth-place` /
//     `*-city-match` shells, one of which filed Concord, North Carolina under the
//     Czech Republic with a Europe/Prague timezone. `geo_boundaries` holds 258
//     country polygons and can adjudicate a row with no children at all.
//
//     ONLY `conflict_%` VERDICTS ARE ACTIONABLE. The raw "polygon disagrees" test
//     reports 50 rows of which 23 are false positives, and every one of the six
//     `seo_indexable` ones is a false positive: dependent territories with no
//     polygon of their own (Réunion, Martinique) and border-precision artifacts
//     (Gibraltar 0.4 km, Podčetrtek 0.7, Siebengewald 1.3, Niagara Falls 0.1).
//     Those land as `abstain_%` and must never be "fixed" — the function's own
//     comment says so. Reporting them here would train the reader to ignore it.
//
//     WARN, not fail: the three known survivors (Concord, and the Lyss / Martigny
//     same-town pairs) are recorded decisions that cannot be repaired by moving a
//     country — `uk_cities_country_name_active` forbids it — so hard-failing would
//     be permanently red on a state a human already dispositioned.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/city_country_polygon_conflicts`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_min_km: 50 }),
  })
  if (!res.ok) {
    console.warn(`⚠ city_country_polygon_conflicts → HTTP ${res.status} (RPC missing? migration 50000501100000)`)
    console.warn('  This check measured NOTHING — it did not pass.')
  } else {
    const rows = (await res.json()) ?? []
    if (!Array.isArray(rows)) {
      console.error('✗ city_country_polygon_conflicts returned a non-array — the probe is broken')
      FAILED = true
    } else {
      const actionable = rows.filter((r) => String(r.verdict ?? '').startsWith('conflict'))
      const abstained = rows.filter((r) => String(r.verdict ?? '').startsWith('abstain'))
      // A detector that abstains on nothing has been widened into the sweep this
      // exists to prevent. Absence of abstentions is a fault, not a clean corpus.
      if (rows.length > 0 && abstained.length === 0) {
        console.error('✗ city_country_polygon_conflicts reported no abstentions at all —')
        console.error('  the dependent-territory / border guards are not firing. Do NOT act on its output.')
        FAILED = true
      }
      for (const r of actionable) {
        console.warn(
          `⚠ ${r.city_name} (${r.city_slug}) filed ${r.stored_code}, coordinates fall in ` +
          `${r.polygon_code}, ${r.km_to_stored} km from ${r.stored_code} [${r.verdict}]`,
        )
      }
      if (actionable.length === 0) {
        console.log(`✓ No city coordinate contradicts its country (${abstained.length} abstentions preserved)`)
      } else {
        console.warn(`  ${actionable.length} actionable; repair via apply_city_country_repair, never a bare UPDATE`)
      }
    }
  }
}

// 4c. Venue dedup health (2026-09-06). Same omission as 4b, one entity later: the
//     dedup section covered city and event and nothing else, so the VENUE auto arms
//     matched zero of 483 candidate pairs while dedup_truth_sweep reported success
//     nightly at 05:50 in mode='full' with consecutive_failures=0, and 530 pairs
//     aged in the review queue for 43 days.
//
//     The honest boundary is the same one 4b states. A BLOCKED engine hard-fails
//     here; a BLIND one does not, because in that state would_merge and merges_7d
//     both read zero. The rotting-backlog WARNING is the rule that would actually
//     have surfaced this incident, and it is a warning because a deep queue during
//     an import is legitimate.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/venue_dup_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!res.ok) {
    console.warn(`⚠ venue_dup_signals → HTTP ${res.status} (RPC missing? migration 20330101100500)`)
    console.warn('  This check measured NOTHING — it did not pass.')
  } else {
    const vn = (await res.json()) ?? {}
    const wouldMerge = vn.would_merge
    const merges7 = Number(vn.merges_last_7d ?? 0)
    const openPairs = Number(vn.open_pairs ?? 0)
    const oldestH = Number(vn.oldest_open_pair_hours ?? 0)
    const medianH = Number(vn.median_open_pair_hours ?? 0)

    // "Could not look" must never read as "looked and found none".
    if (vn.dry_run_error) {
      console.error(`✗ venue dedup dry run failed: ${vn.dry_run_error}`)
      console.error('  run_dedup_truth_sweep(venue, dry_run) is the probe; it is broken, so nothing below was measured.')
      FAILED = true
    } else if (wouldMerge === null || wouldMerge === undefined) {
      console.error('✗ venue_dup_signals returned no would_merge and no error — the probe is broken')
      FAILED = true
    } else if (Number(wouldMerge) > 0 && merges7 === 0) {
      console.error(`✗ Venue dedup sees ${wouldMerge} auto-eligible pair(s) and has merged none in 7 days`)
      console.error('  Check admin_automations dedup_truth_sweep conditions.mode is "full", and that')
      console.error('  merge_venues is not throwing — run the dry run and read `merge_error` in its result.')
      FAILED = true
    }

    // In mode=full an auto-eligible pair sitting in the review queue should be
    // structurally impossible: the merge branch runs before the queue branch.
    const stuckAuto = Number(vn.open_auto_eligible ?? 0)
    if (stuckAuto > 0) {
      console.error(`✗ ${stuckAuto} auto-eligible venue pair(s) stuck in dedup_review_queue`)
      console.error('  Either the merge cap is biting every run, or mode is not "full".')
      FAILED = true
    }

    // A merge whose audit row carries no schema marker cannot be undone — its
    // reparenting was recorded as counts only. 20350101100000 made
    // _venue_merge_core stamp it; if this goes non-zero the LIVE function has
    // drifted from that migration (it has been fully restated three times
    // already), and every merge since is unrecoverable. Zero tolerance, no
    // baseline allowance: one row means the recording stopped.
    //
    // Windowed to 7 days on purpose. merges_pre_schema_total counts the ~1,544
    // rows that predate the fix; those are permanently in this class, are never
    // backfilled, and are NOT a regression.
    const unreversible = Number(vn.merges_unreversible_since_fix ?? 0)
    if (unreversible > 0) {
      console.error(`✗ ${unreversible} venue merge(s) recorded with no reversibility data since the fix landed`)
      console.error('  _venue_merge_core is not stamping details.schema — diff it against 20350101100000.')
      console.error('  Those merges cannot be undone; unmerge_venues will refuse them without p_force.')
      FAILED = true
    }

    // 20330101100300 retired run_venue_fuzzy_automerge by revoking its grant (it
    // has no cron and no registry row, so the grant is the only way in). It merges
    // on the old 150 m gate and with NO memory of rejected pairs.
    if (vn.legacy_automerge_callable === true) {
      console.error('✗ run_venue_fuzzy_automerge is callable by `authenticated` again — retired in 20330101100300')
      console.error('  It has no rejection memory: it can re-merge a pair a human explicitly rejected.')
      FAILED = true
    }

    // Warning: the backlog. The signal that would have caught the original
    // incident, and it needs a human rather than a red build.
    //
    // Keyed on the MEDIAN age, not the oldest. Measured on the post-deploy state:
    // 202 open, oldest 424h, median ~0h — 200 rows freshly re-queued by the new
    // arms plus two hand-annotated stragglers left for a human on purpose. An
    // oldest-based rule warns there, on a correct deploy, every run, forever.
    if (openPairs > 200 && medianH > 336) {
      console.warn(
        `⚠ Venue dedup review backlog: ${openPairs} open pairs, median age ${medianH}h (>14d)`,
      )
      console.warn('  Nobody is draining /admin/inbox?queue=dedup-review, or the arms are mis-specified')
      console.warn('  and are queueing pairs that should auto-merge. Read a sample before tuning anything.')
    }
    console.log(
      `✓ Venue dup signals: would_merge=${wouldMerge}, would_queue=${vn.would_queue}, ` +
      `merges_7d=${merges7}, open=${openPairs} (median ${medianH}h, oldest ${oldestH}h)`,
    )
  }
}

// 4d. Venue dedup: same premises + shared contact + same name fingerprint
//     (99991797770653). "Reno's Relax" / "Renos Relax Sauna" sat side by side because
//     every venue generator keyed on the NAME. run_venue_premises_dedup (daily 17:41)
//     merges pairs at one address with one phone or website. The sentinel reports the
//     LAST RUN rather than rescanning: the full scan takes 30-60 s, past PostgREST's 8 s.
//     A missing cron or a run that left pairs behind hard-fails; a stale run warns.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/venue_premises_dup_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (res.status === 404) {
    console.warn('⚠ venue_premises_dup_signals → 404 (migration 99991797770653 not applied yet?)')
    console.warn('  This check measured NOTHING — it did not pass.')
  } else if (!res.ok) {
    console.error(`✗ venue_premises_dup_signals → HTTP ${res.status}`)
    FAILED = true
  } else {
    const vp = (await res.json()) ?? {}
    if (vp.probe_ok !== true) {
      console.error('✗ venue_premises_dup_signals returned no probe_ok — the probe is broken')
      FAILED = true
    } else if (vp.registered !== true || vp.cron_scheduled !== true) {
      console.error(`✗ venue_premises_dedup is not scheduled (registered=${vp.registered}, cron=${vp.cron_scheduled})`)
      console.error('  Same-address duplicates with one phone/website will accumulate unmerged.')
      FAILED = true
    } else if (vp.last_run_at == null) {
      console.warn('⚠ venue_premises_dedup has not run yet (first run is 17:41 UTC)')
    } else {
      const ageH = (Date.now() - new Date(vp.last_run_at).getTime()) / 3.6e6
      const pending = Number(vp.last_pending ?? 0)
      const errors = Number(vp.last_errors ?? 0)
      console.log(`  venue_premises_dedup: last run ${ageH.toFixed(1)}h ago, pairs ${vp.last_pairs}, merged ${vp.last_merged}, pending ${pending}, errors ${errors}`)
      if (errors > 0 || pending > 0) {
        console.error(`✗ venue_premises_dedup left ${pending} pair(s) unmerged (${errors} merge error(s)): ${vp.last_first_error ?? ''}`)
        FAILED = true
      }
      if (ageH > 50) {
        console.warn(`⚠ venue_premises_dedup last ran ${ageH.toFixed(0)}h ago (daily job)`)
      }
    }
  }
}

// 4d. The other ten dedup types (2026-09-12). 4b and 4c exist because venue and event
//     each went blind while the nightly sweep reported success — event for eleven days.
//     The remaining ten had no sentinel at all, so the same failure there is invisible:
//     marketplace, personality, city, hotel, milestone, organization, news,
//     queer_village, country, group.
//
//     TWO CALLS, deliberately. `dedup_signals_all()` is the CHEAP pass (queue, audit and
//     drain-rate keys for all twelve, milliseconds) because the expensive part — a
//     dry-run sweep — measured 34.6s for twelve types and no HTTP call survives that.
//     `would_merge` there is null with `dry_run_error: 'not probed'`, which is the point:
//     an unprobed type must never read like a clean one. Types with a real backlog are
//     then probed individually.
//
//     THE NEW GATE IS THE DRAIN RATE, and it is the one the existing two would have
//     missed. 4b/4c fail on `would_merge > 0 && merges_7d === 0` — an engine with work it
//     is not doing. The live state on 2026-09-12 was the opposite: arms SATURATED
//     (would_merge 0 on both), venue queue pinned at its 200/night cap five nights in six,
//     and `human_decisions_7d` = 0. Both halves of that predicate read zero, so it is
//     silent while the backlog compounds.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/dedup_signals_all`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}',
  })
  if (!res.ok) {
    // Warn, never pass silently: a missing RPC and a healthy fleet must not look alike.
    console.warn(`⚠ dedup_signals_all → HTTP ${res.status} (RPC missing? migration 29000101100500)`)
    console.warn('  This check measured NOTHING — it did not pass.')
  } else {
    const all = await res.json()
    const types = Object.keys(all ?? {})
    if (types.length !== 12) {
      console.error(`✗ dedup_signals_all returned ${types.length} types, expected 12`)
      FAILED = true
    }

    for (const t of types) {
      const d = all[t] ?? {}

      // A null would_merge with no stated reason is a broken probe, not a clean type.
      if (d.would_merge === null && !d.dry_run_error) {
        console.error(`✗ dedup_signals(${t}) reports no would_merge and no reason — the probe is broken`)
        FAILED = true
      }

      // Reversibility drift, for every type now — not just venue. A merge stamped with
      // no schema marker cannot be undone. Anchored to the first stamped merge, so the
      // rows that legitimately predate the fix (merges_pre_schema_total) are excluded.
      const unrev = Number(d.merges_unreversible_since_fix ?? 0)
      if (unrev > 0) {
        console.error(`✗ ${unrev} ${t} merge(s) recorded with no reversibility data since the fix landed`)
        console.error(`  The live merge core has drifted from 29000101100000/100200 — those merges cannot be undone.`)
        FAILED = true
      }

      // The drain-rate warning. Not a hard fail: a deliberate backlog on a low-value
      // type is a product choice, and a red build nobody can act on is one people learn
      // to ignore. It fires only when the queue is BOTH large and genuinely stagnant.
      const open = Number(d.open_pairs ?? 0)
      const opened = Number(d.opened_7d ?? 0)
      const human = Number(d.human_decisions_7d ?? 0)
      const medianH = Number(d.median_open_pair_hours ?? 0)
      if (open > 100 && opened > 0 && human === 0 && medianH > 168) {
        console.warn(
          `⚠ ${t} dedup queue is not draining: ${open} open, +${opened} queued in 7d, ` +
          `0 human decisions, median age ${medianH}h`,
        )
        console.warn('  A queue that only grows converges on never. Either review it at')
        console.warn('  /admin/inbox?queue=dedup-review, widen the auto arms, or close the')
        console.warn('  provably-distinct pairs (run_dedup_close_distinct).')
      }
    }

    const summary = types
      .filter((t) => Number(all[t]?.open_pairs ?? 0) > 0)
      .map((t) => `${t}=${all[t].open_pairs}`)
      .join(' ')
    console.log(`✓ Dedup signals: 12 types, open pairs ${summary || 'none'}`)
  }
}

// 4a-bis. Evidence-free MASS closes of the dedup queue (2026-09-25).
//
//     On 2026-09-20 an autonomous pass closed 676 open pairs in one burst because
//     "confidence is below the merge threshold" -- which describes the PRODUCER'S
//     uncertainty (0.70 is the sweep's own score for an uncorroborated candidate), not
//     evidence about the pair. One row in that burst scored 0.97. Because
//     `status='rejected'` is the sweep's permanent memory, roughly half that cohort --
//     real duplicates with a mislinked city -- became permanently unfindable, and the
//     symptom was a CLEAN QUEUE. Every other check in this file got greener.
//
//     Gates on VOLUME, not on note text: "was there evidence" is not mechanically
//     decidable from a string, and a prefix allowlist is satisfied by the next pass that
//     picks a conforming prefix. Measured over all history the legitimate closer's
//     ceiling is 125 rejections/day, against incidents of 591 and 676.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/dedup_close_burst_signals`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}',
  })
  if (!res.ok) {
    console.warn(`⚠ dedup_close_burst_signals → HTTP ${res.status} (RPC missing? migration 99991790384573)`)
    console.warn('  This check measured NOTHING — it did not pass.')
  } else {
    const d = await res.json()
    if (!d?.probe_ok) {
      console.error('✗ dedup_close_burst_signals did not report probe_ok — the probe is broken')
      FAILED = true
    } else if (Number(d.closes_total_ever ?? 0) === 0) {
      console.error('✗ dedup_close_burst_signals sees no machine closes in all of history — it is measuring nothing')
      FAILED = true
    } else {
      const bursts = Array.isArray(d.bursts) ? d.bursts : []
      for (const b of bursts) {
        console.error(`✗ ${b.closes} dedup pairs closed as "distinct" by machine on ${b.day} (threshold ${d.burst_threshold})`)
        console.error(`  note: ${b.sample_note}`)
      }
      if (bursts.length > 0) {
        console.error('  A close that large was not reviewed pair-by-pair, and status=rejected is')
        console.error('  permanent: the sweep never re-suggests a rejected pair. If the pass was')
        console.error('  right, reopen nothing; if it closed on a confidence score rather than on')
        console.error('  evidence about each pair, restore them to open before the trail is cold.')
        FAILED = true
      } else {
        console.log(`✓ Dedup close bursts: none in ${d.window_days}d (max day ${d.max_day_count}, threshold ${d.burst_threshold})`)
      }
    }
  }
}

// 4b. Place dedup corroboration (2026-09-15). The requirement is that dedup of
//     countries, cities and villages rests on real geographical sources and names,
//     and never suggests merging two different PLACES. The engine satisfies it
//     structurally today -- both city candidate generators are name-identity-bound
//     -- but an emergent zero is indistinguishable from a blind engine, which is the
//     lesson `would_merge: 0` has already taught this repo twice, so it is checked.
//
//     The literal rule ("same name") would condemn correct data: 146 of the 160
//     string-differing city merges are the exonym and official-name class
//     (Kapstadt/Cape Town, Venedig/Venice), which are one real place. Corroboration
//     is therefore name identity, a comma qualifier, a SHARED WIKIDATA ID, or same
//     country within 10 km.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/place_merge_name_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!res.ok) {
    // A failed probe must SAY so rather than fall through to a reassuring default.
    console.warn(`⚠ place_merge_name_signals → HTTP ${res.status} (78000101100000 not applied?) — this check measured NOTHING`)
  } else {
    const sig = await res.json()
    let sectionOk = true

    // Reported before any violation count: zero merges means the probe is
    // measuring nothing, not that the merge graph is clean.
    const total = Number(sig?.merges_total ?? 0)
    if (total === 0) {
      console.warn('⚠ place_merge_name_signals reports ZERO merges — the probe is measuring nothing, not passing')
      sectionOk = false
    }

    // ZERO-INVARIANT. A queued pair IS a suggestion to a human, and suggesting a
    // merge of two different places is the thing the requirement forbids.
    if (!('suggested_uncorroborated' in (sig ?? {}))) {
      console.warn('⚠ place_merge_name_signals has no suggested_uncorroborated key — that check measured NOTHING')
      sectionOk = false
    } else {
      const sugg = Number(sig.suggested_uncorroborated ?? 0)
      if (sugg > 0) {
        const ex = Array.isArray(sig?.suggested_examples) ? sig.suggested_examples : []
        console.error(`✗ ${sugg} open place dedup suggestion(s) pair two places with nothing corroborating them:`)
        for (const pair of ex.slice(0, 10)) console.error(`    ${pair}`)
        console.error('  A queued pair is a suggestion. Neither name identity, a comma qualifier,')
        console.error('  a shared wikidata_qid nor <10 km in one country links these rows.')
        FAILED = true
        sectionOk = false
      }
    }

    // ADVISORY, and non-zero by design: 13 merges on record are uncorroborated and
    // each needs its own decision (district merges this codebase deliberately does
    // not reverse, plus correct-but-unverifiable rows with no coordinates and no
    // QID, plus the exonym-onto-a-junk-shell case below). Gating at the baseline
    // would ship red on arrival — the cry-wolf shape already removed once from the
    // dedup backlog rule — so it prints the pairs and fails only on GROWTH, which
    // means a NEW uncorroborated merge was made.
    //
    // 12 → 13 on 2026-09-19: `London <=> Londres`, and the merge is CORRECT — the
    // gate fired, the pair was read by hand, and the answer was benign. The drop
    // row is a `data_source='event-city-match'` shell (slug `tmp-5cc324d4-…`,
    // placeholder, deindexed, 0 venues) whose own data is junk: coordinates
    // 18.2597/-66.7085 sit in PUERTO RICO while its country_id is GB. It held
    // exactly one child, a London event (Shoreditch pub tour, EC2A 3NW, 1.3 km
    // from the London row), which the merge moved onto London correctly.
    //
    // All four arms are structurally blind here, which is why it scores `none`
    // rather than being a bad merge: despaced names differ (`london`/`londres`),
    // no comma qualifier, NEITHER row has a wikidata_qid — London itself has none
    // — and the geo arm measures 6,817 km because the shell's coordinates are
    // Puerto Rican. It is the documented correct-but-unverifiable exonym class,
    // the same as Venedig/Venice and Biel/Bienne, with a junk shell on one side.
    //
    // 13 -> 14 (2026-09-23, 99991790173553): `Luxembourg <=> Luxemburg`. Three
    // rows were Luxembourg City -- the real one, a comma-qualified shell 8 m
    // away, and a `personality-birth-place` shell carrying Q1842. All four arms
    // are blind to the third: the despaced names differ, there is no comma
    // qualifier, the geo arm measures 22.8 km because the SHELL's coordinates
    // are a bad free-text geocode, and the shared-QID arm cannot see it because
    // the merge moves Q1842 onto the survivor and CLEARS it from the loser (so
    // that unmerge_cities cannot resurrect two live rows holding it).
    //
    // The evidence that it is one city was resolved live rather than inferred:
    // Q1842's own P625 is Point(6.13 49.611388888) -- the survivor's
    // coordinates, 8 m away -- and its P1082 is 137678, BYTE-IDENTICAL to the
    // shell's stored population. Same documented correct-but-unverifiable class
    // as Venedig/Venice, Biel/Bienne and London/Londres above.
    //
    // 14 -> 23 (2026-09-23, 99991790187863): eighteen `personality-birth-place`
    // shells whose NAME is a district of a city we already hold, merged into
    // that city -- nine of them score uncorroborated.
    //
    // `place_pair_corroboration` has FOUR arms and none of them is the one
    // these merges rest on: the parent city is named INSIDE the child's own
    // name (`Berlin-Charlottenburg`, `Wuppertal-Elberfeld`). The name arms want
    // the two names to be the same or to share a comma tail; the geo arm wants
    // 10 km, and `Berlin-Lichterfelde` (11.5 km) and `Berlin-Wittenau`
    // (10.3 km) sit just past it while the three Rixdorf rows and
    // `Spandau, Berlin` carry NO coordinates at all.
    //
    // Measured, not estimated: the full stack of this PR was dry-run on prod in
    // a rolled-back transaction and reported exactly 23.
    //
    // Considered and rejected: adding "child name starts with parent name" as a
    // fifth arm. It would keep this number flat and make the merge graph
    // self-describing, but it means restating a shared function that the
    // `suggested_uncorroborated` ZERO-invariant depends on — and a hand-made
    // merge with stated evidence is not what that gate exists to police.
    // 2026-09-30: 23 -> 24. The new pair is `Tokyo <=> Ch Ku`, merged 2026-09-29 20:30.
    // `Ch Ku` is a mangled Japanese ward name (the macrons stripped from Chūō-ku),
    // minted by `venue-city-match` on 2026-09-28, 10.8 km from Tokyo's centroid, no
    // QID of its own, 14 venues reparented to Tokyo, audit `schema:1` so reversible.
    // Same district-into-parent class as the Hamburg and Essen entries above, which is
    // why it is a baseline move and not an investigation: a district was never a city,
    // so unmerging would resurrect a non-place row.
    // 2026-12-18: 24 -> 74. All 74 merged_examples were read by hand and fall in
    // three correct classes the four corroboration arms do not recognise:
    // EXONYMS (London <= Londres, Havana <= La Habana, Hadera <= חדרה, Khartoum <=
    // Khartum, Strasbourg <= Straßburg), ADMIN-UNIT NAMES of the same place
    // (Linköping <= Linköpings kommun, Cotswold <= Cotswold District, Rhodes <=
    // Municipal Unit of Rhodes, Rustenburg <= Rustenburg Local Municipality), and
    // DISTRICTS folded into their city per the Ortsteil rule (New York <= Queens /
    // Flushing / Staten Island, Lima <= Barranco, London <= Kew, Bangkok <= Bang
    // Kapi). The 50 new rows came from merges on 2026-10-21..11-20 (Colmar <=
    // Kolmar, Kalamata <= Καλαμάτα, Caracas <= Parroquia San Juan). None joins two
    // different places. Those merge audits record no `actor`, which is why the
    // jump could not be attributed to a job; that gap is separate.
    const BASELINE_UNCORROBORATED = 74
    const unc = Number(sig?.merged_uncorroborated ?? 0)
    if (unc > BASELINE_UNCORROBORATED) {
      const ex = Array.isArray(sig?.merged_examples) ? sig.merged_examples : []
      console.error(`✗ uncorroborated place merges grew ${BASELINE_UNCORROBORATED} → ${unc} — a new merge joined two places on no evidence:`)
      for (const pair of ex.slice(0, 20)) console.error(`    ${pair}`)
      FAILED = true
      sectionOk = false
    } else if (unc > 0) {
      console.log(`  ${unc} merge(s) on record are uncorroborated (baseline ${BASELINE_UNCORROBORATED}, each a known decision)`)
    }

    if (sectionOk) {
      console.log(
        `✓ Place dedup corroboration clean (${total} merges, ${sig?.queue_rows_scanned ?? 0} open place pairs scanned, 0 uncorroborated suggestions)`,
      )
    }
  }
}

// 5a. Wrong-entity Wikidata links on the glossary (2026-08-29). tag-enrichment-sweep
//     resolved a tag's QID by fetching the Wikipedia summary of its RAW NAME and
//     adopting whatever the redirect served — `golden-shower` → Cassia fistula,
//     `passing` → Q4 death, which then published ICPC-2 A96 through the weekly
//     tag_medical_codes_sync. 1,535 identifiers were cleared. The sweep's work-list is
//     `wikidata_id is null`, i.e. exactly those rows, so it revisits every one of them
//     and the cohort regrows the moment the guard in _shared/tag-wiki-guard.ts stops
//     holding. NO BASELINE ALLOWANCE: the RPC only reports a tag that re-acquired the
//     SAME id it was cleared of, which the guard makes unreachable, so one row means
//     the guard is gone — not that a human relinked something.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/tag_wikidata_repair_regressions`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!res.ok) {
    console.warn(`⚠ tag_wikidata_repair_regressions → HTTP ${res.status} (RPC missing?)`)
  } else {
    const rows = await res.json()
    if (Array.isArray(rows) && rows.length > 0) {
      console.error(`✗ ${rows.length} glossary tag(s) re-acquired the wrong Wikidata id they were cleared of:`)
      for (const r of rows.slice(0, 10)) console.error(`    /tags/${r.slug} → ${r.wikidata_id}`)
      console.error('  tag-enrichment-sweep is adopting name-resolved identities again.')
      console.error('  Check mayAdoptWikiIdentity in supabase/functions/_shared/tag-wiki-guard.ts is still called.')
      FAILED = true
    }
    console.log('✓ No glossary tag has re-acquired a cleared wrong-entity Wikidata id')
  }
}

// 5a-bis. Personality wrong-entity regression (2026-09-19). The same namesake
//     chimera as the glossary, on people, where it is defamation rather than a
//     botany stub: our Jason Collins row carried the NBA player's birth date,
//     death date and social handles, and /personalities/lee-smith served a named
//     Māori language and gay rights advocate's biography as its <meta
//     description> under the title "Lee Smith — Adult performer". Repaired by
//     99970101100100 (84 public rows), 99991789833562 (125 out of the adult-link
//     queue) and 99991789840157 (4 whose text came from the Wikipedia extract).
//     Nothing watched it afterwards.
//
//     SQL cannot call Wikidata, so this cannot tell you a NEW identifier is
//     wrong. It watches the three things it can prove: a refuted id coming back,
//     a disposed row losing its recorded decision, and a retracted biography
//     returning. `unverified_reachable` is a work-list size and only prints.
//
//     That decision used to be a `SKIP_<uuid>` stuffed into `wikidata_qid`.
//     99991790059731 retired the overload corpus-wide — `wikidata_qid` now holds
//     a real Q-id or NULL and nothing else, and the decision moved to the typed
//     `wikidata_status` column (`not_found`), which personality-refresh reads
//     before deciding whether to re-resolve. 99991790384521 moved this invariant
//     onto that column; it did not relax it.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/personality_wikidata_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!res.ok) {
    console.error(`✗ personality_wikidata_signals → HTTP ${res.status} (RPC missing? not applied?)`)
    FAILED = true
  } else {
    const s = await res.json()
    if (!s || s.probe_ok !== true) {
      console.error('✗ personality_wikidata_signals returned no probe_ok — treating as broken, not clean')
      FAILED = true
    } else {
      // A clean corpus and an unreadable one both return zeroes. Assert the
      // probe is reading something before trusting its zeroes.
      if ((s.rows_with_qid ?? 0) < 1000) {
        console.error(
          `✗ personality_wikidata_signals sees only ${s.rows_with_qid} rows with a Q-id — the probe is not reading the corpus`,
        )
        FAILED = true
      }
      for (const [key, msg] of [
        ['qid_regressed', 'personalit(ies) re-acquired the refuted Wikidata id they were cleared of'],
        ['sentinel_lost', 'disposed personalit(ies) no longer record their wikidata decision'],
        ['retracted_text_back', 'retracted wrong-person biograph(ies) have returned'],
      ]) {
        if ((s[key] ?? 0) > 0) {
          console.error(`✗ ${s[key]} ${msg}`)
          for (const e of (s.examples ?? []).slice(0, 5)) {
            console.error(`    /personalities/${e.slug} → ${e.qid} (was ${e.was})`)
          }
          if (key === 'qid_regressed') {
            console.error('  personality-refresh is adopting name-resolved identities again.')
            console.error('  Check resolveByNameAndProfession() still gates on isHuman() + occupation overlap.')
          }
          if (key === 'sentinel_lost') {
            console.error('  A disposed row must carry wikidata_status=not_found and no Q-id.')
            console.error('  Losing not_found puts the row back into name resolution; keeping it')
            console.error('  alongside a Q-id is incoherent. personality-refresh reads that column.')
          }
          FAILED = true
        }
      }
      console.log(
        `✓ Personality wrong-entity repairs intact (${s.dispositioned} dispositioned, ` +
          `${s.unverified_reachable} reachable rows never swept)`,
      )
    }
  }
}

// 5a-ter. City wrong-entity regression. The same namesake chimera as the glossary
//     and the personalities, on PLACES, where it makes a travel platform tell a
//     reader that Frisco, Texas IS San Francisco. Repaired by 20261102100000
//     (Geneva, Alabama wearing Q71, by hand) and 99991790358713 (11 rows found by
//     sweeping all 2,959 QID-bearing cities against live Wikidata P625 -- Par in
//     Cornwall serving Paris's article, Kos serving Koszalin's, a Kent village
//     wearing St Petersburg's governor as its mayor). Nothing watched it after.
//
//     SQL cannot call Wikidata, so this cannot tell you a NEW identifier is wrong
//     -- that sweep is an out-of-band job. It watches the three things it can
//     prove, and the middle one is specific to cities: `city-factual-backfill`
//     re-fetches the article by the CACHED `wikipedia_title` independently of the
//     QID, so a title creeping back re-publishes the wrong article even while the
//     identifier stays null.
//
//     `coord_disagree` is the work-list size and only prints. It REPLACED
//     `coord_unswept` (99991790619179), which was counted from a key nothing ever
//     wrote — 0 of 3,032 rows — so it read 3,031 forever and hid the ~156 rows that
//     really do hold another place's identifier. The replacement is SELF-DRAINING:
//     a row counts only while it still holds the id its verdict was about, so
//     clearing or correcting the id removes it with no second write.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/city_wikidata_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (res.status === 404) {
    // NOT-YET-DEPLOYED is a different fact from BROKEN, and conflating them makes a
    // required gate block the merge that would deploy it: this script runs against
    // LIVE prod from a PR branch, so a hard fail here cannot be cleared until after
    // the merge it prevents — the deadlock CLAUDE.md records for `Critical paths`.
    // The absence is still NAMED, so it never reads as a clean corpus, which is the
    // rule that matters (`accessibility_contradictions`). Same shape as
    // `admin_automation_tracking_gaps` below. ONLY a 404 is tolerated — a 500 or a
    // malformed body still fails, so a genuinely broken sentinel cannot hide here.
    console.warn('⚠ city_wikidata_signals not deployed yet (404) — migration pending, not clean')
  } else if (!res.ok) {
    console.error(`✗ city_wikidata_signals → HTTP ${res.status}`)
    FAILED = true
  } else {
    const s = await res.json()
    if (!s || s.probe_ok !== true) {
      console.error('✗ city_wikidata_signals returned no probe_ok — treating as broken, not clean')
      FAILED = true
    } else {
      // A clean corpus and an unreadable one both return zeroes. Assert the probe
      // is reading something before trusting its zeroes.
      if ((s.rows_with_qid ?? 0) < 1000) {
        console.error(
          `✗ city_wikidata_signals sees only ${s.rows_with_qid} cities with a Q-id — the probe is not reading the corpus`,
        )
        FAILED = true
      }
      for (const [key, msg] of [
        ['qid_regressed', 'cit(ies) re-acquired the refuted Wikidata id they were cleared of'],
        [
          'wrong_title_back',
          'repaired cit(ies) carry a wikipedia_title again — the wrong article will be re-fetched',
        ],
        ['retracted_desc_back', 'retracted wrong-place description(s) have returned'],
      ]) {
        if ((s[key] ?? 0) > 0) {
          console.error(`✗ ${s[key]} ${msg}`)
          for (const e of (s.examples ?? []).slice(0, 5)) console.error(`    ${e}`)
          FAILED = true
        }
      }
      // `coord_checked` is reported beside the work list on purpose: a clean corpus
      // and a stamp that never landed both give `coord_disagree: 0`, and the count
      // of rows carrying ANY verdict is what tells them apart.
      if ((s.coord_checked ?? 0) < 100) {
        console.error(
          `✗ city_wikidata_signals sees only ${s.coord_checked} coordinate verdicts — the stamp is not landing`,
        )
        FAILED = true
      }
      console.log(
        `✓ City wrong-entity repairs intact (${s.dispositioned} dispositioned, ` +
          `${s.coord_disagree} of ${s.coord_checked} checked still hold a far-away id)`,
      )
    }
  }
}

// 5b. Automation run-tracking gaps (2026-09). Until this landed, 142 of 144
//     enabled cron automations had never recorded a run, so consecutive_failures
//     never moved and auto-pause could not fire. These two checks keep it that
//     way only if it stays true.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/admin_automation_tracking_gaps`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!res.ok) {
    console.warn(`⚠ admin_automation_tracking_gaps → HTTP ${res.status} (RPC missing?)`)
  } else {
    const gaps = await res.json()

    // A cron command that reaches net.http_post through a helper we have NOT
    // patched would be projected from cron.job_run_details as a success the
    // moment the request is enqueued — a false green that also resets
    // consecutive_failures. That is strictly worse than the blank column this
    // system replaced, so it fails the build rather than warning.
    const untracked = gaps.untracked_http_dispatchers ?? []
    if (untracked.length > 0) {
      console.error(
        `✗ Automations dispatching HTTP through an untracked helper: ${untracked.join(', ')} — ` +
          `route the helper through public.automation_http_post and add it to admin_automation_tracked_callers`,
      )
      FAILED = true
    }

    // Runs left open long past any pg_net timeout mean the reaper is not
    // running; net._http_response is only retained ~6h, so a stalled reaper
    // loses the evidence permanently rather than catching up later.
    const openRuns = Number(gaps.open_runs_over_1h ?? 0)
    if (openRuns > 50) {
      console.error(`✗ ${openRuns} automation runs open >1h — admin_automation_reap is not running`)
      FAILED = true
    }

    // A run the reaper closed as "committed without issuing an HTTP request"
    // is correct for a conditional poster and is ALSO what a DROPPED FILING
    // looks like — and a run with zero filed requests can never increment
    // consecutive_failures, so it is a permanent green that can neither
    // auto-pause nor record a real failure.
    //
    // That is not hypothetical: pg_net's request-id sequence reset on
    // 2026-10-12 and replayed ids admin_automation_run_requests already held,
    // whose PRIMARY KEY was request_id alone, so `on conflict do nothing`
    // silently swallowed the filing. Measured share of finished runs:
    // 0.6%/day for the whole preceding week (48 runs — the genuinely
    // conditional posters), then 9.4% → 48.0% → 24.7% → 62.8%. 5% is ~8x the
    // measured baseline and catches it on day one.
    //
    // A RATE, not a zero-invariant: conditional posters are legitimate. The
    // denominator is read first, because zero no_request out of zero finished
    // runs is a dead reaper, not a clean bill — and an absent key must not
    // read as a clean corpus either.
    const noReq = gaps.no_request_24h
    if (!noReq || noReq.finished === undefined) {
      console.error(
        '✗ admin_automation_tracking_gaps returned no no_request_24h — sentinel not deployed (migration 99991792224357)',
      )
      FAILED = true
    } else if (Number(noReq.finished) === 0) {
      console.error('✗ no automation run finished in 24h — the reaper is not running at all')
      FAILED = true
    } else if (Number(noReq.pct) > 5) {
      console.error(
        `✗ ${noReq.no_request} of ${noReq.finished} automation runs in 24h (${noReq.pct}%) filed NO request — ` +
          `baseline is 0.6%. Runs with zero filed requests book as permanent greens and can never auto-pause. ` +
          `Check whether pg_net's id sequence has reset below max(request_id) in admin_automation_run_requests.`,
      )
      FAILED = true
    } else {
      console.log(
        `✓ no_request runs at ${noReq.pct}% of ${noReq.finished} finished runs in 24h (baseline 0.6%)`,
      )
    }

    // A client-side pg_net timeout is absence of evidence, not evidence of
    // failure, so it is recorded as 'partial' and deliberately does NOT
    // auto-pause. That makes this warning the only thing standing between an
    // unverifiable job and looking healthy: nobody has ever seen one of its
    // outcomes. Fix per job by raising timeout_milliseconds in the registered
    // command until the response fits inside it.
    const unverifiable = gaps.unverifiable_automations ?? []
    if (unverifiable.length > 0) {
      console.warn(
        `⚠ ${unverifiable.length} automation(s) whose every run in 24h was unverifiable ` +
          `(client-side timeout / lost request): ${unverifiable.join(', ')} — raise timeout_milliseconds`,
      )
    }

    const silent = gaps.silent_automations ?? []
    if (silent.length > 0) {
      console.warn(`⚠ ${silent.length} at-most-daily automation(s) with no recorded run in 48h: ${silent.slice(0, 15).join(', ')}${silent.length > 15 ? ', …' : ''}`)
    } else {
      console.log('✓ Every at-most-daily automation recorded a run in the last 48h')
    }
  }
}

// 5c. News sources the rotation is not reaching (2026-09-03).
//
// news_sources_eligible ordered `reliability_score DESC, last_fetched_at ASC` —
// reliability PRIMARY — while source-rss-news asks for 15 rows a run. 293 live
// sources sat at score 1.000 and exactly two at 0.999, so those two ranked ~294
// and could never enter the window. NewsData.io and GNews.io went 53 days
// without a fetch while every health column on the row read healthy:
// is_active=true, auto_paused=false, consecutive_failures=0, last_error=''.
//
// Nothing could have caught that. consecutive_failures counts FAILED fetches
// and a fetch that never runs cannot fail, so the entire existing health
// apparatus was measuring a source that was not being asked to do anything.
// This check asks the only question that distinguishes the state: when was it
// last actually visited?
//
// 20280423151137 inverted the sort keys so staleness outranks reliability, and
// reliability now scales the re-fetch interval instead. Starvation is therefore
// structurally impossible and this has no baseline allowance — one source over
// the threshold means the ordering regressed or a new exclusion appeared.
const starveRes = await fetch(`${BASE}/rest/v1/rpc/news_source_starvation_stats`, {
  method: 'POST',
  headers: { ...headers, 'Content-Type': 'application/json' },
  body: '{}',
})
if (!starveRes.ok) {
  // An unreachable probe is not a clean result. Same rule as the absent-key
  // branch above: "nobody looked" must never print like "nothing found".
  console.warn(`⚠ news_source_starvation_stats → HTTP ${starveRes.status} —`)
  console.warn('  20280423151137 is not applied, so this check measured NOTHING (it did not pass).')
} else {
  const starve = await starveRes.json()
  const starved = starve.starved ?? {}
  const starvedNames = Object.keys(starved)
  if (starvedNames.length > 0) {
    console.error(`✗ ${starvedNames.length} active news source(s) not fetched in over 7 days: ${JSON.stringify(starved)}`)
    console.error('  These are eligible, unpaused and error-free — they are simply never selected.')
    console.error('  Check news_sources_eligible ordering first: if the fleet is saturated at one')
    console.error(`  reliability_score (currently ${starve.distinct_reliability_scores} distinct value(s) across`)
    console.error(`  ${starve.active_sources} active sources), a lower score is an exile, not a demotion.`)
    FAILED = true
  }
  console.log(`✓ News source rotation: 0 starved of ${starve.active_sources} active (no baseline)`)
}

// 6. Search reindex drain (P1 overhaul, 2026-08): entity writes enqueue into
//    search_reindex_queue; search_reindex_drain applies them every minute. When
//    it stops, nothing reaches search_documents and every newly committed
//    venue/event/city is invisible to /search, autocomplete and the
//    recommendation RPCs while the site itself looks entirely normal.
//
//    LIVENESS, NOT DEPTH, is the signal. This check used to fail only on
//    `depth > 25000 && oldestMin > 60`, and on 2026-08-22 it sat through a real
//    freeze: the drain had been auto-paused for 70 minutes with 9,565 rows
//    queued, which cleared the age half and missed the depth half, so it warned
//    and passed. Depth cannot decide this in either direction — a HEALTHY drain
//    working through a 25k backfill at 400 rows/min legitimately leaves the
//    oldest row an hour old, while a DEAD drain on a quiet day never gets deep
//    at all. Whether it ran is unambiguous, so that is what fails the build.
reindexDrain: {
  const drain = await getOrReport('admin_automations?slug=eq.search_reindex_drain&select=enabled', 'search_reindex_drain registry row')
  if (drain === null) break reindexDrain
  if (!drain.length) {
    // Not "nothing to check": the registry row IS the schedule for this job
    // (sync_automations_to_cron drives pg_cron from it), so a missing row means
    // nothing runs the drain at all.
    console.error('✗ no admin_automations row for search_reindex_drain — nothing schedules the drain')
    FAILED = true
    // `drain[0].enabled` on the next line would throw on an empty result.
    break reindexDrain
  }
  if (!drain[0].enabled) {
    console.error('✗ search_reindex_drain is DISABLED — the whole search index is frozen')
    console.error('  Check admin_automation_runs.summary for `auto_paused` before assuming a human did it:')
    console.error('  a later success resets consecutive_failures/last_run_status but never re-enables the row.')
    FAILED = true
  }

  const stats = await getOrReport('search_reindex_drain_stats?select=ran_at,failed&limit=1', 'search_reindex_drain_stats')
  if (stats === null) break reindexDrain
  if (!stats.length) {
    console.warn('⚠ search_reindex_drain_stats empty — the drain has never run')
  } else {
    const staleMin = (Date.now() - new Date(stats[0].ran_at).getTime()) / 60000
    if (staleMin > 15) {
      console.error(`✗ search_reindex_drain last ran ${staleMin.toFixed(0)}min ago (schedule is every minute) — index frozen`)
      FAILED = true
    }
    if (stats[0].failed > 0) {
      console.warn(`⚠ last drain re-queued ${stats[0].failed} row(s) after per-row errors`)
    }
  }

  // Lost and poison reindexes (99991798029226). search_documents_sync() counts
  // a failed enqueue instead of swallowing it, and the drain parks an entity in
  // search_reindex_dead after 5 failed index attempts. Either means an entity
  // whose search document is stale with nothing left to retry it.
  // 400/404 = migration not applied yet (the nightly run reads the live DB).
  const lossRes = await fetch(`${BASE}/rest/v1/search_reindex_drain_stats?select=enqueue_failed,last_enqueue_failure_at&limit=1`, { headers })
  if (lossRes.ok) {
    const [loss] = await lossRes.json()
    const recentMin = loss?.last_enqueue_failure_at
      ? (Date.now() - new Date(loss.last_enqueue_failure_at).getTime()) / 60000
      : Infinity
    if (recentMin < 24 * 60) {
      console.error(`✗ search reindex enqueue failed ${loss.enqueue_failed} time(s) in total, last ${recentMin.toFixed(0)}min ago — see the Postgres WARNING 'search_documents_sync: reindex enqueue failed'`)
      FAILED = true
    }
  } else if (lossRes.status !== 400 && lossRes.status !== 404) {
    console.error(`✗ search_reindex_drain_stats enqueue probe → HTTP ${lossRes.status}`)
    FAILED = true
  }
  const deadRes = await fetch(`${BASE}/rest/v1/search_reindex_dead?select=entity_type,entity_id,attempts,last_error&limit=5`, {
    headers: { ...headers, Prefer: 'count=exact' },
  })
  if (deadRes.ok) {
    const dead = Number(deadRes.headers.get('content-range')?.split('/')[1] ?? 0)
    if (dead > 0) {
      console.error(`✗ ${dead} entit(ies) in search_reindex_dead (failed to index 5 times):`)
      for (const d of await deadRes.json()) console.error(`  ${d.entity_type} ${d.entity_id}: ${d.last_error}`)
      console.error('  Fix the cause, then re-queue: insert into search_reindex_queue and delete the dead row.')
      FAILED = true
    }
  } else if (deadRes.status !== 404) {
    console.error(`✗ search_reindex_dead probe → HTTP ${deadRes.status}`)
    FAILED = true
  }

  const res = await fetch(`${BASE}/rest/v1/search_reindex_queue?select=created_at&order=id.asc&limit=1`, {
    headers: { ...headers, Prefer: 'count=exact' },
  })
  if (!res.ok) {
    console.warn(`⚠ search_reindex_queue probe → HTTP ${res.status} (pre-P1 schema?)`)
  } else {
    const depth = Number(res.headers.get('content-range')?.split('/')[1] ?? 0)
    const rows = await res.json()
    const oldestMin = rows.length ? (Date.now() - new Date(rows[0].created_at).getTime()) / 60000 : 0
    if (depth > 5000 || oldestMin > 15) {
      console.warn(`⚠ search_reindex_queue busy: depth=${depth}, oldest=${oldestMin.toFixed(0)}min (backfill in flight is normal)`)
    } else {
      console.log(`✓ search reindex drain healthy (depth=${depth})`)
    }
  }
}

// 6b. Auto-paused-then-recovered automations, for EVERY slug (2026-08-25).
//
//    Check 6 above has described this exact mechanism in prose since 2026-08-22
//    — "a later success resets consecutive_failures/last_run_status but never
//    re-enables the row" — while testing it for ONE automation out of ~240.
//    Four days later the same mechanism took `workflow_dispatcher_1min` out and
//    nothing noticed for 40 hours: it is the sole stepper for every DAG, so all
//    seven ingestion pipelines stopped mid-run, news/events/venue ingest went to
//    ~0 rows/day, and push notifications died with it. It was the THIRD
//    occurrence (search_reindex_drain 2026-08-22, admin_automation_reap
//    2026-08-16). A sentinel that names the failure mode but scopes itself to a
//    single slug is how a known bug keeps landing.
//
//    THE PAUSE ERASES ITS OWN EVIDENCE, which is what makes this hard to see by
//    hand: auto-pause sets enabled=false, then any later success resets
//    consecutive_failures to 0 and last_run_status to 'success' WITHOUT
//    re-enabling. The row then reads exactly like a deliberate human retirement.
//    The only durable record is `summary.auto_paused` on the historical run row,
//    so that — not the automation row — is what this reads.
//
//    FAIL vs WARN is the whole design. "Disabled" alone cannot fail the build:
//    plenty of rows are legitimately retired or genuinely broken
//    (marketplace_variant_backfill sits at 288 real consecutive failures and
//    SHOULD stay paused). The false-disable has a distinct shape — it was
//    auto-paused, and then it went back to succeeding, and it is still off:
//
//        auto_paused in history  AND  consecutive_failures = 0
//                                AND  last_run_status = 'success'
//                                AND  enabled = false
//
//    Verified against production 2026-08-25: this rule flags exactly the
//    false-disables (it caught marketplace_taxonomy_backfill, an 8th victim of
//    the same sweep that the by-hand restore had missed — 21,613 listings still
//    unclassified, so demonstrably not a retirement) and leaves all ten
//    genuinely-paused/retired rows on the warn path.
autoPausedRecovered: {
  const since = new Date(Date.now() - 14 * 864e5).toISOString()
  const disabled = await getOrReport('admin_automations?enabled=is.false&select=id,slug,consecutive_failures,last_run_status,description', 'disabled automations')
  if (disabled === null) break autoPausedRecovered
  if (disabled.length) {
    const ids = disabled.map((a) => a.id).join(',')
    const pausedRuns = await getOrReport(
      `admin_automation_runs?automation_id=in.(${ids})&summary->>auto_paused=eq.true&started_at=gte.${since}&select=automation_id`,
      'auto-pause history of disabled automations',
    )
    if (pausedRuns === null) break autoPausedRecovered
    const pausedIds = new Set(pausedRuns.map((r) => r.automation_id))
    const suspects = disabled.filter((a) => pausedIds.has(a.id))
    // A row can be auto-paused AND THEN deliberately retired, and the columns
    // this rule reads cannot tell that apart from a transient blip: a retired
    // job's last run often succeeded, which is exactly the false-disable shape.
    // `venue_accessibility_osm` (20261217100000) is the case that surfaced it —
    // retired for a measured 2.7% match rate while its final run reported
    // success. Without this, a deliberate retirement hard-fails CI for the 14
    // days its auto_paused run rows stay in the window.
    //
    // Deliberately a WARN, not a silent drop: the marker moves a row off the
    // fail path but it still gets named on every run, so "retired" cannot
    // quietly become "invisible". Anything claiming retirement has to say so in
    // its own description, which is a migration-reviewed change.
    // `[COMPLETED` counts too. A batched backfill whose work is finished is the
    // second legitimate reason to be off, and it is NOT a false disable: the
    // job succeeded, cleared its queue, and was switched off on purpose —
    // which is precisely the shape this rule fires on. marketplace_affiliate_-
    // backfill carried an accurate `[COMPLETED 2026-07-04: 6.5k fake copies
    // cleared, remaining=0]` and still hard-failed CI, because the regex only
    // knew one word. Re-verified 2026-09-10: its fake affiliate_url copies are
    // still at zero. Both markers stay on the WARN path, so a finished backfill
    // is still named on every run and cannot become invisible.
    const RETIRED_RE = /\[(RETIRED|COMPLETED)\b/i
    const retired = suspects.filter((a) => RETIRED_RE.test(a.description ?? ''))
    const live = suspects.filter((a) => !retired.includes(a))
    // Recovered but still switched off — the row's own columns say "healthy".
    const falseDisabled = live.filter(
      (a) => Number(a.consecutive_failures) === 0 && a.last_run_status === 'success',
    )
    const stillFailing = live.filter((a) => !falseDisabled.includes(a))

    if (retired.length) {
      console.warn(
        `⚠ ${retired.length} automation(s) auto-paused then deliberately retired or completed (expected to stay off): ` +
          retired.map((a) => a.slug).join(', '),
      )
    }

    if (stillFailing.length) {
      console.warn(
        `⚠ ${stillFailing.length} automation(s) auto-paused and still failing (expected to stay off): ` +
          stillFailing.map((a) => `${a.slug}(${a.consecutive_failures})`).join(', '),
      )
    }
    if (falseDisabled.length) {
      console.error(
        `✗ ${falseDisabled.length} automation(s) auto-paused, then RECOVERED, and never re-enabled: ` +
          falseDisabled.map((a) => a.slug).join(', '),
      )
      console.error('  Their last recorded run SUCCEEDED — the pause was a transient blip, not a decision.')
      console.error('  They are off and, if pg_cron has already been reconciled, unscheduled as well.')
      console.error('  Restore: UPDATE admin_automations SET enabled=true, consecutive_failures=0 WHERE slug IN (…);')
      console.error("  then SELECT sync_automations_to_cron(true) — and CHECK its `recreated` list actually names them:")
      console.error("  an action of type 'rpc' carries no action.command, so the reconciler CANNOT reschedule it and")
      console.error('  the cron must be recreated from the migration that first scheduled it.')
      FAILED = true
    }
    if (!falseDisabled.length) {
      console.log(`✓ No auto-paused-then-recovered automations (${disabled.length} disabled row(s) checked)`)
    }
  }
}

// 6c. Auto-paused STAGING DRAINS (2026-11-22).
//
//    6b only hard-fails a pause that later RECOVERED, i.e. a later run succeeded. A
//    paused job never runs again, so it can never record that success: a drain
//    paused by a platform outage reads "auto-paused and still failing" forever and
//    6b only warns. That is how ev_drain_dedup and vn_drain_dedup sat off from
//    2026-11-20 09:22 (a PostgREST "schema cache" outage that 500'd every edge
//    function) until 2026-11-22: approved staging rows stopped at
//    dedup_status='pending', which no commit takes, while every other signal read
//    green. And mp_drain_relevance_backlog had been off since 2026-11-03, outside
//    6b's 14-day window entirely.
//
//    A drain is the ONLY consumer of its stage, so "paused" means "that stage stops",
//    whatever the cause. Any *_drain_* row that is off and was auto-paused (last
//    status, or its counter at the threshold) hard-fails, with no time window. A
//    drain that should stay off says so in its description with [RETIRED] or
//    [COMPLETED], the same migration-reviewed marker 6b honours.
pausedDrains: {
  const rows = await getOrReport(
    'admin_automations?enabled=is.false&select=slug,consecutive_failures,auto_pause_threshold,last_run_status,last_run_at,description',
    'disabled automations (drains)',
  )
  if (rows === null) break pausedDrains
  const drains = rows.filter((a) => /_drain_/.test(a.slug))
  const paused = drains.filter(
    (a) =>
      !/\[(RETIRED|COMPLETED)\b/i.test(a.description ?? '') &&
      (a.last_run_status === 'auto_paused' ||
        Number(a.consecutive_failures) >= Number(a.auto_pause_threshold ?? 3)),
  )
  if (paused.length) {
    console.error(
      `✗ ${paused.length} staging drain(s) auto-paused and still off — their pipeline stage has stopped: ` +
        paused.map((a) => `${a.slug} (since ${String(a.last_run_at ?? '?').slice(0, 10)})`).join(', '),
    )
    console.error('  Read the paused run rows before restoring: a burst of 500s across MANY functions is a')
    console.error('  platform outage, not the drain. Restore = enabled=true + consecutive_failures=0 + recreate the')
    console.error('  cron via admin_automation_effective_command() (precedent: 99991795370640). To keep one off on')
    console.error('  purpose, put [RETIRED] or [COMPLETED] in its description.')
    FAILED = true
  } else {
    console.log(`✓ No auto-paused staging drains (${drains.length} disabled drain row(s) checked)`)
  }
}

// 6d. Umbrella automations (2026-12-25). Some admin_automations rows are GATES:
//    ~29 api_private reconcile_*/retire_* functions return {"skipped":"paused"}
//    while review_automatic_resolution is disabled. When that umbrella auto-paused
//    on 2026-12-23 (one failing sub-reconciler) every gated function stopped while
//    their own crons kept recording success; 326 classified tag proposals waited
//    two days. 6b only WARNS on "auto-paused and still failing", which is right
//    for a leaf job and wrong for a gate. An umbrella (a slug that >= 2 functions
//    test for `not enabled`) in lifecycle_state='auto_paused' hard-fails here;
//    a deliberate disable is lifecycle_state='paused' and is not reported.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/automation_umbrella_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (res.status === 404) {
    console.warn('⚠ automation_umbrella_signals → HTTP 404 — umbrella sentinel NOT DEPLOYED (migration 99991798212631). This is absence of a check, not absence of defects.')
  } else if (!res.ok) {
    const detail = (await res.text()).slice(0, 200)
    console.error(`✗ automation_umbrella_signals → HTTP ${res.status} — the gate could not run. ${detail}`)
    FAILED = true
  } else {
    const u = (await res.json()) ?? {}
    const paused = Array.isArray(u.auto_paused) ? u.auto_paused : null
    if (u.probe_ok !== true || paused === null) {
      console.error('✗ automation_umbrella_signals returned no probe_ok/auto_paused — that check measured NOTHING')
      FAILED = true
    } else if (Number(u.umbrellas_total ?? 0) < 1) {
      // Positive control: review_automatic_resolution alone gates ~29 functions.
      console.error(`✗ automation_umbrella_signals found 0 umbrellas over ${u.gate_functions_scanned} gate functions — the probe matches nothing`)
      FAILED = true
    } else if (paused.length) {
      console.error(
        `✗ ${paused.length} umbrella automation(s) AUTO-paused — every function they gate is returning "paused" while its own cron reads green: ` +
          paused.map((a) => `${a.slug} (${a.gated_functions} fns, since ${String(a.since ?? '?').slice(0, 10)})`).join(', '),
      )
      console.error('  Find the failing sub-job in admin_automation_runs (summary/error of the auto_paused run), fix it,')
      console.error('  then re-arm: enabled=true, consecutive_failures=0, lifecycle_state=active. To keep one off on')
      console.error("  purpose, set lifecycle_state='paused' — that is a deliberate disable and is not reported here.")
      FAILED = true
    } else {
      console.log(`✓ No umbrella automation auto-paused (${u.umbrellas_total} umbrellas over ${u.gate_functions_scanned} gate functions)`)
    }
  }
}

// 7. Embedding drain (2026-08). `workers/ingest` is the ONLY writer of the
//    1024-dim vectors in content_embeddings, which feed search_embeddings — the
//    vector arm of search_hybrid. Nothing checked it, and it had been starving
//    for months: sized as a "backstop" for a Supabase DB webhook that does not
//    exist (zero triggers reach net.http_request), at 15 rows / 10 min for all
//    eleven entity types, with a newest-first work list so the tail was never
//    reached. 6,209 marketplace listings were keyword-searchable and
//    vector-invisible; nothing anywhere said so.
//
//    LIVENESS FAILS, DEPTH ONLY WARNS — the same rule the search_reindex_drain
//    check above had to learn. A big import legitimately makes this deep and
//    old for a few hours, so depth cannot decide it; but workers/ingest is the
//    sole writer of the table, so "nothing has been embedded in 30 minutes
//    while work is queued" is unambiguous.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/get_stale_embedding_backlog`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!res.ok) {
    console.warn(`⚠ get_stale_embedding_backlog → HTTP ${res.status} (RPC missing?)`)
  } else {
    const b = await res.json()
    const missing = Number(b.total_missing ?? 0)
    const stale = Number(b.total_stale ?? 0)
    const depth = missing + stale
    const lastMin = b.last_embedded_at
      ? (Date.now() - new Date(b.last_embedded_at).getTime()) / 60000
      : Infinity

    // The cron is every 5 minutes; 30 covers a couple of missed runs.
    if (depth > 0 && lastMin > 30) {
      console.error(
        `✗ embedding drain silent for ${Number.isFinite(lastMin) ? lastMin.toFixed(0) + 'min' : 'ever'} ` +
          `with ${depth} rows queued (${missing} never embedded) — new content is vector-invisible`,
      )
      console.error('  Check the queer-guide-search-ingest cron in the Cloudflare dashboard.')
      console.error('  A 1027 on any *.queer.guide worker means the account request quota, not this worker.')
      FAILED = true
    }

    const oldestH = b.oldest_dirty_at
      ? (Date.now() - new Date(b.oldest_dirty_at).getTime()) / 3600000
      : 0
    // No baseline allowance is set here yet on purpose: at 200 rows every 5
    // minutes the drain clears 57,600/day, so once the 2026-08 backlog is gone
    // a steady-state depth in the thousands means intake outran the drain and
    // DRAIN_LIMIT needs raising. Measure a week of steady state before turning
    // either of these into a hard failure.
    if (missing > 5000 || oldestH > 24) {
      console.warn(
        `⚠ embedding backlog: ${missing} missing + ${stale} stale, head of queue ${oldestH.toFixed(0)}h old ` +
          `(${JSON.stringify(b.missing ?? {})}) — raise DRAIN_LIMIT if this is steady state, not an import`,
      )
    } else {
      console.log(`✓ embedding drain healthy (depth=${depth}, last write ${lastMin.toFixed(0)}min ago)`)
    }
  }
}

// 8. LLM provider chain (2026-08). NVIDIA sits in front of Cloudflare Workers
//    AI for every edge-function chat call, and it is NOT behind AI Gateway
//    (unsupported provider) — so llm_call_log.provider is the only place the
//    path is visible at all. Two failure modes are invisible without this:
//
//    (a) NVIDIA silently serving NOTHING. The rate limiter denies when its RPC
//        is unreachable, which is the safe direction but means a function
//        deployed ahead of its migration falls back 100% of the time and just
//        looks like a normal Cloudflare bill.
//    (b) The circuit stuck open long after the cause cleared.
//
//    WARN-ONLY, ALL OF IT. NVIDIA being unavailable is the fallback working
//    correctly, not an outage — nothing is broken, we are just paying
//    Cloudflare. Failing CI on it would train people to ignore this check.
{
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString()
  const res = await fetch(
    `${BASE}/rest/v1/llm_call_log?select=provider&called_at=gte.${since}`,
    { headers },
  )
  if (!res.ok) {
    console.warn(`⚠ llm_call_log probe → HTTP ${res.status} (provider column missing?)`)
  } else {
    const rows = await res.json()
    const by = {}
    for (const r of rows) by[r.provider ?? 'unattributed'] = (by[r.provider ?? 'unattributed'] ?? 0) + 1
    const total = rows.length
    const nvidia = by.nvidia ?? 0

    // `last_error` is NOT selected, because this table does not have that
    // column — and asking for it made the whole probe useless. PostgREST
    // answers an unknown select column with 400 42703, so `cb.ok` was always
    // false, `breaker` was always null, and failure mode (b) — the one named
    // four lines up — could never be reported. Worse, the block then fell
    // through to the ✓ branch and declared the chain healthy. Verified
    // 2026-09-02: `select=code,name` → 200, `select=code,name,last_error` → 400.
    //
    // The reason a breaker tripped lives in the edge-function logs, as
    // `[llm-router] nvidia <kind> ... status=<n>: <body>` — the router prints
    // it precisely because there is nowhere on this row to store it.
    const cb = await fetch(
      `${BASE}/rest/v1/api_circuit_breakers?select=state,open_until,failure_count&api_name=eq.llm.nvidia`,
      { headers },
    )
    // A failed probe must SAY so. Silently treating it as "no breaker row" is
    // how the bug above survived: the check reported success while measuring
    // nothing at all.
    if (!cb.ok) {
      console.warn(
        `⚠ llm.nvidia breaker probe → HTTP ${cb.status} — circuit state NOT checked ` +
          `(a column in the select probably does not exist)`,
      )
    }
    const breaker = cb.ok ? (await cb.json())[0] : null

    if (breaker?.state === 'open') {
      console.warn(
        `⚠ llm.nvidia circuit OPEN until ${breaker.open_until} after ` +
          `${breaker.failure_count} failure(s) — reason is in the edge-function logs: ` +
          `grep '[llm-router] nvidia'`,
      )
    } else if (total > 0 && nvidia === 0) {
      console.warn(
        `⚠ ${total} LLM calls in 24h and NOT ONE went to NVIDIA (${JSON.stringify(by)}) — ` +
          'check NVIDIA_API_KEY is set and that migration 20261014100000 (llm_rate_acquire) has applied; ' +
          'a missing rate RPC makes the router fall back silently, every time',
      )
    } else if (total === 0) {
      console.log('✓ LLM provider chain: no calls in 24h (nothing to report)')
    } else {
      console.log(
        `✓ LLM provider chain: ${((nvidia / total) * 100).toFixed(0)}% of ${total} calls on NVIDIA ` +
          `(${JSON.stringify(by)})`,
      )
    }
  }
}

// 9. Harm-reduction source freshness (2026-08-30). `substance_interactions`
//    backs /tags/interactions, which answers "can I combine these two?" — and
//    it had NO watcher of any kind. Nothing checked it because nothing wrote to
//    it: the 421 TripSit rows were loaded once by 20260909172500 and sat at
//    `fetched_at = 2026-08-15` with no cron, no registry row, and no sentinel.
//    A rating nobody re-checks is a claim we are making on our own authority
//    while printing someone else's name under it.
//
//    THE EXPECTED-FRESH SET IS DERIVED, NOT LISTED. `ingestion_sources` rows
//    whose `target_table` is this table ARE the automated paths, and their
//    `slug` is the value written into `substance_interactions.source`. Writing
//    `['tripsit']` here would repeat the mistake check 6b was added to fix — a
//    sentinel hardcoded to one slug while its own comment described the general
//    mechanism — and would leave a future eve&rave or FDA sync permanently
//    unwatched. A source with no registered path is a hand-curated import and
//    can only warn; it has nothing to be late for.
//
//    THE GATE ARMS ITSELF. Between this shipping and the first cron firing the
//    data is genuinely stale, so an unconditional fail would ship red and train
//    people to ignore it. `max(fetched_at) > automation registered_at` means
//    the path has demonstrably written at least once; until then it warns —
//    but only for two weeks, after which "registered and has never written a
//    row" is itself the failure.
substanceFreshness: {
  const STALE_FAIL_DAYS = 14 // two missed runs of a weekly schedule
  const days = (iso) => (Date.now() - new Date(iso).getTime()) / 864e5

  const sources = await getOrReport(
    'ingestion_sources?target_table=eq.substance_interactions&is_enabled=is.true&select=slug,name,schedule',
    'substance interaction sources',
  )
  if (sources === null) break substanceFreshness
  // An explicit limit with a guard, because PostgREST's default page is 1000 and
  // a silently truncated read would compute `max(fetched_at)` over a SUBSET —
  // which reads as staleness that is not there, or hides staleness that is. 476
  // rows today; the guard is what makes growing past the page size loud.
  const ROW_CAP = 5000
  const rows = await getOrReport(`substance_interactions?select=source,fetched_at&limit=${ROW_CAP}`, 'substance_interactions')
  if (rows === null) break substanceFreshness

  if (rows.length === 0) {
    console.error('✗ substance_interactions is EMPTY — /tags/interactions renders nothing')
    FAILED = true
    // Continuing would iterate the per-source loop zero times and print the
    // freshness gate's ✓ — the exact vacuous pass its positive control exists
    // to prevent.
    break substanceFreshness
  }
  if (rows.length >= ROW_CAP) {
    console.error(`✗ substance_interactions read hit the ${ROW_CAP}-row cap — per-source max(fetched_at) is computed over a truncated set and cannot be trusted`)
    FAILED = true
    // The rest of this section computes max(fetched_at) over that truncated
    // set; the whole point of the guard is that the number is not usable.
    break substanceFreshness
  }

  // POSITIVE CONTROL: this gate must be watching something.
  //
  // The source query filters `is_enabled=is.true`, and PostgREST answers a
  // no-match with an empty SET, not an error — so flipping that one flag makes
  // the loop below iterate zero times and the whole staleness gate pass while
  // checking nothing. The rows keep serving either way (476 today). The only
  // trace would be tripsit quietly joining the "no automated refresh path"
  // warn beside the hand-curated sources, which reads as normal.
  //
  // Note the flag is NOT the one the loop already handles: that branch reads
  // `admin_automations.enabled`, a different column in a different table. A
  // source disabled in `ingestion_sources` never reaches it.
  //
  // Failing is deliberate. Retiring the last automated refresher for
  // drug-interaction data should require saying so in code, not a silent flag
  // flip — same reasoning as "retiring a cron means retiring the registry row".
  if (sources.length === 0) {
    console.error(
      `✗ substance_interactions has ${rows.length} rows but NO enabled row in ingestion_sources — ` +
        `the staleness gate is disarmed and would have passed without checking anything`,
    )
    FAILED = true
  }

  const newest = new Map()
  const counts = new Map()
  for (const r of rows) {
    counts.set(r.source, (counts.get(r.source) ?? 0) + 1)
    if (!newest.has(r.source) || r.fetched_at > newest.get(r.source)) newest.set(r.source, r.fetched_at)
  }

  // Registration time of each automated path, so "has it ever written?" is
  // answerable without depending on run tracking.
  const autoSlugs = sources.map((s) => s.slug)
  const registered = new Map()
  if (autoSlugs.length) {
    const regs = await getOrReport(
      `admin_automations?slug=in.(${autoSlugs.map((s) => `source_${s}`).join(',')})&select=slug,created_at,enabled`,
      'substance source registry rows',
    )
    if (regs === null) break substanceFreshness
    for (const a of regs) registered.set(a.slug.replace(/^source_/, ''), a)
  }

  const failures = []
  for (const src of sources) {
    const reg = registered.get(src.slug)
    if (!reg) {
      failures.push(`${src.slug}: ingestion_sources says it is automated but there is no source_${src.slug} automation — nothing schedules it`)
      continue
    }
    if (!reg.enabled) {
      failures.push(`${src.slug}: source_${src.slug} is DISABLED — check admin_automation_runs.summary for auto_paused before assuming a human did it`)
      continue
    }
    const last = newest.get(src.slug)
    if (!last) {
      failures.push(`${src.slug}: registered as a source but owns 0 rows in substance_interactions`)
      continue
    }
    const armed = new Date(last) > new Date(reg.created_at)
    const age = days(last)
    if (!armed) {
      if (days(reg.created_at) > STALE_FAIL_DAYS) {
        failures.push(
          `${src.slug}: registered ${days(reg.created_at).toFixed(0)}d ago and has never refreshed a row ` +
            `(newest fetched_at ${last}) — the cron is not firing`,
        )
      } else {
        console.warn(`⚠ ${src.slug} interactions: registered, first run pending (newest fetched_at ${last})`)
      }
      continue
    }
    if (age > STALE_FAIL_DAYS) {
      failures.push(`${src.slug}: newest fetched_at is ${age.toFixed(0)}d old (schedule ${src.schedule}, limit ${STALE_FAIL_DAYS}d)`)
    } else {
      console.log(`✓ ${src.slug} interactions fresh (${counts.get(src.slug)} rows, ${age.toFixed(1)}d old)`)
    }
  }

  // Sources in the data with no registered path. Not a failure — they are
  // one-off curated imports — but the age is worth saying out loud, because
  // "loaded once in August and forgotten" is the exact state this whole check
  // exists because of.
  const manual = [...newest.keys()].filter((s) => !sources.some((x) => x.slug === s))
  if (manual.length) {
    console.warn(
      `⚠ interaction sources with no automated refresh path: ` +
        manual.map((s) => `${s} (${counts.get(s)} rows, ${days(newest.get(s)).toFixed(0)}d old)`).join(', '),
    )
  }

  if (failures.length) {
    console.error(`✗ substance_interactions staleness:`)
    for (const f of failures) console.error(`    ${f}`)
    console.error('  /tags/interactions is serving ratings nobody has re-checked. Check the source_* cron and its breaker.')
    FAILED = true
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 10. Circuit breakers — EVERY row, not just llm.nvidia
//
// This is the blind spot §3.7 of docs/architecture/open-data-integration.md
// names, and 2026-08-30 is what it costs: `eventbrite` reached **500 recorded
// failures with success_count 0** — never once green since the row was created
// on 2026-03-30 — while `admin_automations.ev_fill_eventbrite` reported
// `last_run_status='success'` every 6 hours and stayed `enabled`. The two
// layers disagree by construction whenever a source swallows its per-item
// errors and still returns HTTP 200: `recordFailure` has already run inside
// `withCircuitBreaker`, but a 200 RESETS `consecutive_failures`, so auto-pause
// is structurally unreachable and nothing anywhere goes red. The breaker row is
// the ONLY layer that told the truth, and nothing was reading it.
//
// The signal is `success_count === 0` — "this source has never once worked" —
// NOT the failure count. A high count on a source that also succeeds is a flaky
// upstream; zero successes ever is a dead endpoint, a rejected key, or a wrong
// URL, and it will not fix itself.
//
// DO NOT rewrite this to key on `last_success_at`. That column is only written
// by an explicit `recordSuccess()`, so a source that runs fine but never calls
// it stays frozen forever: `ilga_graphql` reads **2026-04-21** while ILGA
// actually imports nightly and updated 239/250 countries this morning. Judging
// freshness by that column is how a previous session concluded a four-month
// outage that was not happening.
{
  const res = await fetch(
    `${BASE}/rest/v1/api_circuit_breakers` +
      `?select=api_name,state,failure_count,success_count,last_failure_at&state=eq.open`,
    { headers },
  )
  if (!res.ok) {
    console.warn(`⚠ api_circuit_breakers probe → HTTP ${res.status}`)
  } else {
    const open = await res.json()

    // Known and deliberately not-fixed. A reason is mandatory: this map is the
    // difference between "we decided to live with it" and "nobody looked". Same
    // contract as the auto-paused-and-still-failing carve-out for automations —
    // a documented dead source warns; an UNDOCUMENTED one fails.
    const DISPOSITIONED = {
      eventbrite:
        'RETIRED 2026-08-30 (20261107100000). eventbriteapi.com/v3/events/search/ returns 404 ' +
        'with AND without credentials — the 404 precedes auth, so no key fixes it and there is no ' +
        'successor endpoint. Cron unscheduled, registry row disabled, and the events DAG node is a ' +
        'no-op skip via the RETIRED flag. Nothing calls it now, so this row should fall out of the ' +
        '24h window on its own; if it does NOT, something is still invoking source-eventbrite.',
      awin:
        'RETIRED FROM THE DAG 2026-09-20 (99991789915000). AWIN_FEED_URL is set but the feed ' +
        'does not answer 2xx, so mp_fill_awin remains correctly auto-paused. The duplicate ' +
        'marketplace-ingestion source node was removed; the dedicated pause-aware automation is ' +
        'now the sole caller and can be re-enabled if AWIN recovers. This breaker should age out ' +
        'of the 24h window; a newer failure means another caller still exists.',
    }

    const dayAgo = Date.now() - 86400_000
    const neverWorked = open.filter(
      (b) => (b.success_count ?? 0) === 0 && b.last_failure_at && Date.parse(b.last_failure_at) >= dayAgo,
    )
    const undocumented = neverWorked.filter((b) => !DISPOSITIONED[b.api_name])
    // Every open breaker with no entry, whether or not it has ever succeeded.
    // `undocumented` above is the FAILING set (never worked AND no disposition);
    // this is the wider set the closing ✓ has to be honest about.
    const undocumentedOpen = open.filter((b) => !DISPOSITIONED[b.api_name])

    for (const b of open) {
      const tag = DISPOSITIONED[b.api_name] ? 'known' : 'UNDOCUMENTED'
      console.log(
        `  · breaker OPEN [${tag}] ${b.api_name}: ${b.failure_count} failures, ` +
          `${b.success_count ?? 0} successes, last failure ${b.last_failure_at ?? 'never'}`,
      )
    }
    for (const b of neverWorked.filter((x) => DISPOSITIONED[x.api_name])) {
      console.warn(`⚠ ${b.api_name} has never succeeded and is still being called — ${DISPOSITIONED[b.api_name]}`)
    }

    if (undocumented.length > 0) {
      for (const b of undocumented) {
        console.error(
          `✗ ${b.api_name}: circuit OPEN, ${b.failure_count} failures, NEVER succeeded ` +
            `(success_count 0), and still failing as of ${b.last_failure_at}.`,
        )
      }
      console.error(
        '✗ A source that has never once succeeded is being called on a schedule and NOTHING else ' +
          'reports it — the calling automation may well read last_run_status=success, because a ' +
          'source that swallows per-item errors still returns HTTP 200. Find the caller ' +
          "(cron AND `select name from pipeline_definitions where nodes::text ilike '%source-<x>%'` " +
          '— a paused cron does not stop a DAG node), then either repair it or retire it and add a ' +
          'reason to DISPOSITIONED above.',
      )
      FAILED = true
    }
    // The ✓ is gated on `undocumented`, not just on `open`. Written ungated on
    // 2026-08-30 it printed "all with a recorded disposition" directly BENEATH
    // its own ✗ for an undocumented breaker — a reassuring line that was false
    // exactly when the check had just fired. Caught by running the script
    // against a stub whose only open breaker was undocumented; the real nightly
    // never showed it because prod's open breakers were all dispositioned.
    // …and gating it on `undocumented` was still not enough. On the 2026-09-05
    // prod run it printed "all with a recorded disposition" while listing
    //   · breaker OPEN [UNDOCUMENTED] deepcrawl_extract: 5 failures, 8441 successes
    // two lines above. `undocumented` is the FAILING set — never succeeded AND
    // no entry — so a breaker that is undocumented but currently working fell
    // out of it and the ✓ asserted something plainly contradicted on screen.
    //
    // A summary line may only claim what it actually checked. This one now
    // reports the wider set and says why it is not a failure.
    if (open.length === 0) {
      console.log('✓ No circuit breakers open')
    } else if (undocumentedOpen.length === 0) {
      console.log(`✓ ${open.length} breaker(s) open, all with a recorded disposition`)
    } else if (undocumented.length === 0) {
      // "each has succeeded before" is a claim ABOUT success_count, so it may only
      // be made over rows filtered on success_count. `undocumentedOpen` is
      // `open ∧ ¬DISPOSITIONED` and never looks at it — a breaker that is open,
      // undocumented, has NEVER succeeded, and whose last_failure_at is older than
      // 24h drops out of `neverWorked` (which requires the failure to be recent),
      // therefore out of `undocumented`, and lands here. It would print with a ✓
      // described as a flaky upstream: a stalled, never-working source reported as
      // healthy. That is the same "claimed what it did not check" defect this block
      // exists to remove, one set later.
      const provenOpen = undocumentedOpen.filter((b) => (b.success_count ?? 0) > 0)
      const unprovenOpen = undocumentedOpen.filter((b) => (b.success_count ?? 0) === 0)
      if (provenOpen.length > 0) {
        console.log(
          `✓ ${open.length} breaker(s) open; ${provenOpen.length} with no disposition ` +
            `(${provenOpen.map((b) => b.api_name).join(', ')}) — not failed, because each has ` +
            `succeeded before: a flaky upstream, not a dead source. Add a DISPOSITIONED entry if ` +
            `that is a decision rather than an oversight.`,
        )
      }
      if (unprovenOpen.length > 0) {
        console.log(
          `  ⚠ ${unprovenOpen.length} open breaker(s) have NEVER succeeded and carry no ` +
            `disposition (${unprovenOpen
              .map((b) => `${b.api_name}, last failure ${b.last_failure_at ?? 'never'}`)
              .join('; ')}). Not failed here only because the last failure is stale — the 24h ` +
            `window belongs to the check above. Treat as a dead source until proven otherwise.`,
        )
      }
    }
  }
}

// 11. Geographic data quality (2026-09-05)
//
// Before this section there was no geographic check in CI at all —
// pipeline_hygiene_stats() had ten keys and none were geo, and release_gate_checks()
// had none either. Every geo signal lived on an admin page nobody had to open, which
// is how a Key West centroid sat 151 km out in the Gulf of Mexico, propagated to 48
// events and 22 venues by run_event_geo_fill, and was never reported.
//
// AN ABSENT SENTINEL AND A CLEAN ONE MUST NOT LOOK ALIKE, and they fail differently
// here on purpose:
//   - RPC missing entirely  -> ⚠, named as "not deployed". Legitimate while a
//     migration is in flight; db push has been jammed on main and hard-failing here
//     would red the nightly for reasons unrelated to geo.
//   - RPC present, authority EMPTY -> ✗. A containment check over zero polygons
//     returns zero violations, which is indistinguishable from a clean corpus. This
//     is the state the whole section exists to make impossible: geo_boundaries was
//     created with a loader and helper functions and sat at 0 rows.
//
// Baselines may only ever SHRINK. If a number below is beaten, lower it in the same
// PR — that is the ratchet.
const GEO_BASELINE = {
  // Measured on prod 2026-09-05, stable across two consecutive sweeps:
  // 333 venue + 17 event + 2 org country mismatches, 51 offshore, 6 undecidable.
  //
  // An earlier reading of 450 was WRONG and the reason is worth keeping: the
  // first boundary load derived only 9 geo_country_parent rows and zero from the
  // `sovereign` arm, so 41 territory venues (Gibraltar filed GI resolving into
  // GB's polygon, Hong Kong into CN, Puerto Rico and Guam into US, Åland into FI)
  // counted as mismatches. A reload populated all 41 sovereign mappings and they
  // correctly stopped being findings. If this number jumps by ~40, suspect
  // geo_country_parent before suspecting the corpus.
  //
  // 409 -> 364 (forward_repair fixed 45 coordinates) -> 334 (30 venues relinked
  // to the city their coordinate is actually in) -> 296 (a calibrated 2 km
  // border tolerance dropped 38 rows that were never defects) -> 212 (84
  // coordinates restored from the venue_sources payload that produced the row)
  // -> 82 (10 name-geocoded, 120 uncorroborated coordinates RETRACTED to null
  // rather than guessed).
  //
  // The 82 are a floor, not a backlog to grind down: 50 offshore, 6 in disputed
  // features the validator declines to adjudicate, and 24 border-zone rows where
  // the honest answer needs a human — is FKK-Strand Hard in St. Gallen or in
  // Hard, Austria? Driving this toward zero means loosening a rule, and the
  // rules are what stopped a Polish sauna being moved to Ukraine.
  containment_total: 82,
  city_coord_defects_with_content: 7,
  queue_depth_warn: 5000,
  findings_max_age_hours: 48,      // sweep is nightly at 03:55; two misses is stale
}
{
  const res = await fetch(`${BASE}/rest/v1/rpc/geo_hygiene_stats`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!res.ok) {
    console.warn(`⚠ geo_hygiene_stats → HTTP ${res.status} — geo sentinel NOT DEPLOYED (migration 20270816143714). This is absence of a check, not absence of defects.`)
  } else {
    const geo = await res.json()

    const rows = geo.boundary_rows ?? 0
    const cells = geo.boundary_cells ?? 0
    if (rows === 0 || cells === 0) {
      console.error(`✗ Geo authority is EMPTY (geo_boundaries=${rows}, geo_boundary_cells=${cells}) — every containment figure below is vacuous. Run scripts/data-quality/load-geo-boundaries.mjs, then select refresh_geo_boundary_cells().`)
      FAILED = true
    } else {
      console.log(`✓ Geo authority loaded: ${rows} boundary rows, ${cells} cells, ${geo.boundary_iso_codes} ISO codes`)

      // Every country holding content must have either its own polygon or a
      // derived sovereign parent. Without one, geo_country_at resolves nothing
      // inside it and EVERY row under that country reports as a containment
      // mismatch that is not one — so a regression here does not look like
      // missing geometry, it looks like a sudden pile of correct coordinates
      // being flagged. Measured 0 of 191 when this check was added, so it is
      // GATED rather than baselined.
      //
      // The denominator is printed because `without === 0` is equally true of a
      // corpus with no content at all; it is what separates clean from
      // measuring-nothing. An ABSENT key is reported separately from a zero,
      // because an undeployed sentinel must never read as a clean corpus.
      const holding = geo.countries_holding_content
      const withoutGeom = geo.countries_without_geometry
      if (holding === undefined || withoutGeom === undefined) {
        console.warn('⚠ geo_hygiene_stats has no countries_without_geometry key — migration 99991790515886 is not applied. This is absence of a check, not absence of defects.')
      } else if (holding < 150) {
        console.error(`✗ Only ${holding} countries hold content — countries_without_geometry=${withoutGeom} is measuring almost nothing`)
        FAILED = true
      } else if (withoutGeom > 0) {
        console.error(`✗ ${withoutGeom} of ${holding} countries hold venues or events with neither their own boundary polygon nor a derived sovereign parent — every row under them will be reported as a containment mismatch that is not one`)
        FAILED = true
      } else {
        console.log(`✓ Containment resolvable for all ${holding} countries holding content`)
      }

      const total = geo.containment_total ?? 0
      const byClass = geo.containment ?? {}
      if (total > GEO_BASELINE.containment_total) {
        console.error(`✗ Coordinate/country contradictions at ${total}, above the ${GEO_BASELINE.containment_total} baseline: ${JSON.stringify(byClass)}`)
        FAILED = true
      } else {
        if (total < GEO_BASELINE.containment_total) {
          console.log(`✓ Containment findings ${total}, below the ${GEO_BASELINE.containment_total} baseline — lower GEO_BASELINE.containment_total to ${total}`)
        } else {
          console.log(`✓ Containment findings at baseline (${total})`)
        }
      }

      const cityDefects = geo.city_coord_defects_with_content ?? 0
      if (cityDefects > GEO_BASELINE.city_coord_defects_with_content) {
        console.error(`✗ ${cityDefects} cities carry a wrong coordinate AND have venues/events hanging off it (baseline ${GEO_BASELINE.city_coord_defects_with_content}). A bad city centroid propagates to every entity linked to it.`)
        FAILED = true
      } else {
        console.log(`✓ City coordinate defects with content: ${cityDefects}`)
      }

      // Staleness. A sweep that stopped running leaves yesterday's counts looking
      // healthy forever — the same failure mode as the search reindex drain.
      const age = geo.findings_age_hours
      if (age === null || age === undefined) {
        console.error('✗ geo_containment_findings is empty — the sweep has never run, so the counts above measure nothing')
        FAILED = true
      } else if (age > GEO_BASELINE.findings_max_age_hours) {
        console.error(`✗ Geo findings are ${age}h old (limit ${GEO_BASELINE.findings_max_age_hours}h) — geo_containment_sweep has stopped`)
        FAILED = true
      }

      const q = geo.address_queue ?? {}

      // A parked row is not automatically a failure, and treating it as one made
      // this workflow permanently red.
      //
      // `attempts >= 4` is reached two ways. The drain's catch branch stamps the
      // exception message after exhausting its backoff — a real failure. The
      // terminal branch stamps `no_postal_for_coordinates` when Photon ANSWERED
      // and reported that no postcode exists for those coordinates; those rows can
      // never drain, and parking rather than deleting them is the deliberate fix
      // for a delete/re-enqueue loop (see migration 20360901100100). Measured
      // 2026-09-09: 2,537 parked, ALL 2,537 terminal, zero transient — so the old
      // `parked > 0` rule could not go green by any amount of correct work, and it
      // buried a real wrong-entity regression underneath it for six days.
      //
      // The split is computed in Postgres by geo_address_queue_parked() and
      // classified by scripts/lib/geo-address-queue.mjs, unit-tested in both
      // directions. Transient still fails at ONE row — no threshold, no baseline.
      {
        let parked = null
        const pr = await fetch(`${BASE}/rest/v1/rpc/geo_address_queue_parked`, {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: '{}',
        })
        if (pr.ok) parked = await pr.json()
        else console.error(`✗ geo_address_queue_parked → HTTP ${pr.status} (is migration 20360901100100 applied?)`)

        const verdict = classifyParkedQueue(parked)
        if (verdict.level === 'fail') {
          console.error(`✗ ${verdict.message}`)
          FAILED = true
        } else if (verdict.level === 'warn') {
          console.warn(`⚠ ${verdict.message}`)
        } else {
          console.log(`✓ ${verdict.message}`)
        }
      }

      if ((q.depth ?? 0) > GEO_BASELINE.queue_depth_warn) {
        console.warn(`⚠ geo_address_queue depth ${q.depth} (oldest ${q.oldest_hours}h) — the */5 drain moves 25 rows a run`)
      }

      const integrity = geo.integrity_violations ?? {}
      const integrityTotal = Object.values(integrity).reduce((a, b) => a + b, 0)
      if (integrityTotal > 0) {
        console.warn(`⚠ ${integrityTotal} geo_integrity_violations (city_id's country vs the row's own country_id): ${JSON.stringify(integrity)}`)
      }
    }
  }
}

// 11b. Physically impossible city scalars (2026-09-08)
//
// Before this, `area_km2` and `elevation_m` had no validator branch anywhere in
// the pipeline and population was checked only for `isFinite && >= 0`. There was
// also no validate-stage sentinel of any kind — nothing in this file read
// ai_validation_status or the warning distribution. Measured on prod the day
// this was written: 181 impossible areas, 1 impossible elevation, 4 cities more
// populous than their own country, 35 impossible densities. El Reno held an area
// of 8,300,000,226 km2.
//
// The producer was a unit bug: parseCityFacts read a Wikidata quantity's
// `.amount` and ignored its `.unit`, so a P2046 stated in square metres landed
// under the km2 label — a factor of 1e6, which is exactly Calgary's 825,290,000
// against its real 825.29. Fixed at the source; 20360201100100 retracted what
// had already been written.
//
// ZERO TOLERANCE ON THE HARD BOUNDS, ADVISORY ON DENSITY.
//
// The three hard bounds are single-column and unambiguous, so any count is a new
// defect from a producer that stopped checking.
//
// Density is NOT ratcheted, and that is a correction rather than a softening. A
// shrinking baseline was the first design and it was unshippable: the repair
// nulled 181 areas, and `bad_dens` requires `a > 0`, so every one of those rows
// left the density population BY CONSTRUCTION. As city-factual-backfill refills
// them — which this same section's advisory line says it expects — each becomes
// eligible for the density arm for the first time, and a commune-sized area
// landing beside a metro-sized population is the Paris shape, which is already
// counted. The number is therefore designed to RISE, a ratchet forbids exactly
// that, and the "baselines may only shrink" rule would have left no legal
// response but hand-writing another migration. Density is a human backlog; it is
// reported with its trend and never fails the build.
const CITY_SCALAR_DENSITY_REPORTED = 33 // measured 2026-09-08, post-repair. Context, not a gate.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/city_scalar_defects`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  // A 404 is "the migration has not landed yet" — legitimate while db push is in
  // flight, and the geo section above treats it the same way. Anything else is a
  // BROKEN probe: a 500 from a bad plan, a revoked grant, a statement timeout on
  // the full cities scan. Collapsing both into a warning fails open on exactly
  // the cases where the gate is most needed, which is what the message below
  // claims not to do.
  if (res.status === 404) {
    console.warn(`⚠ city_scalar_defects → HTTP 404 — city scalar sentinel NOT DEPLOYED (migration 20360201100000). This is absence of a check, not absence of defects.`)
  } else if (!res.ok) {
    console.error(`✗ city_scalar_defects → HTTP ${res.status} — the gate could not run. Absence of a check is not absence of defects; failing rather than warning so a broken probe cannot read as a clean corpus.`)
    FAILED = true
  } else {
    const d = await res.json()

    // Shape check — NOT a positive control, and it was mislabelled as one until
    // an audit called that out. It proves the probe returns the right KEYS; it
    // proves nothing about whether the gate reports non-zero on a real defect.
    // The mislabel was the worse half: it reads as satisfied, so the next reader
    // would not add the real thing. The actual positive control lives in
    // src/lib/__tests__/cityScalarBounds.test.ts, which feeds the section
    // fixtures with known-bad counts and asserts it fails.
    //
    // What this does catch: PostgREST returns whatever the function returns, so a
    // renamed or dropped key arrives as `undefined` and every `?? 0` below would
    // report a clean corpus having measured nothing. An ABSENT key and a ZERO
    // count must not look alike — the accessibility_contradictions rule.
    const REQUIRED = [
      'area_impossible',
      'elevation_impossible',
      'population_exceeds_country',
      'density_impossible',
      'retracted_pending_refill',
    ]
    const missing = REQUIRED.filter((k) => d?.[k] === undefined)
    if (missing.length) {
      console.error(`✗ city_scalar_defects is missing ${missing.join(', ')} — the gate cannot report what it does not return, so this is a broken probe, not a clean corpus`)
      FAILED = true
    } else {
      // Hard bounds: no baseline, no floor. Each is a single column that is
      // wrong on its own terms, so one row is a regression.
      const hard = [
        ['area_impossible', 'area <= 0 or > 200,000 km2'],
        ['elevation_impossible', 'elevation < -500 m or > 5,300 m'],
        ['population_exceeds_country', 'city more populous than its own country'],
      ]
      let hardTotal = 0
      for (const [key, label] of hard) {
        hardTotal += d[key]
        if (d[key] > 0) {
          const sample = JSON.stringify((d.samples ?? {})[key.split('_')[0]] ?? [])
          // Name the producer that actually writes these. The defect this gate
          // was built for came from city-factual-backfill, which UPDATEs `cities`
          // directly; `pipeline-validate` never sees that path and an engineer
          // sent to inspect the validate stage would find nothing wrong there.
          console.error(`✗ ${d[key]} cities: ${label}. Bounds live in _shared/city-scalar-bounds.ts. Check city-factual-backfill (direct writes to cities, the usual source) before pipeline-validate (staging path only). Samples: ${sample}`)
          FAILED = true
        }
      }
      if (hardTotal === 0) console.log('✓ No physically impossible city area/elevation/population')

      // Advisory only — see the comment on CITY_SCALAR_DENSITY_REPORTED for why
      // this must not gate. Reported with its direction so a real jump is still
      // visible to a human reading the log.
      const dens = d.density_impossible
      const delta = dens - CITY_SCALAR_DENSITY_REPORTED
      const trend = delta === 0 ? 'unchanged' : delta > 0 ? `up ${delta}` : `down ${-delta}`
      console.log(`  Density defects: ${dens} (${trend} vs the 2026-09-08 reading of ${CITY_SCALAR_DENSITY_REPORTED}) — advisory, human backlog. Expected to rise as retracted areas refill.`)

      // Advisory. These were emptied by the repair and refill on the affected
      // city's next city-factual-backfill visit, now that the unit conversion is
      // correct. The number should fall on its own; a flat line across runs means
      // the refill path is dead, which the retraction itself would otherwise hide.
      if (d.retracted_pending_refill > 0) {
        console.log(`  ${d.retracted_pending_refill} retracted city areas awaiting refill by city-factual-backfill (expected to fall; a flat line means the refill path stopped)`)
      }
    }
  }
}

// ── Audio/video stored in news_articles.image_url (2026-09-08) ────────────
//
// source-rss-news's extractMediaUrl took the first <enclosure url="..."> with
// no type check, and on a podcast item the enclosure IS the audio — 5,607 rows,
// 2,405 of them seo_indexable and therefore serving an MP3 as og:image.
//
// Standalone RPC rather than a key on pipeline_hygiene_stats(): adding one
// there means restating that function's whole body, which is a merge-collision
// surface (same reason event_dup_signals/venue_dup_signals are separate).
//
// Zero-tolerance, no baseline and no floor. news_articles_zz_reject_non_image_url
// makes this state unreachable through INSERT and UPDATE, so a non-zero count is
// never drift — it is a writer that got around the trigger.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/news_image_signals`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}',
  })
  if (!res.ok) {
    // A failed probe must SAY it failed. Falling through to a default would
    // report a clean corpus on the strength of never having looked — the same
    // shape as the `last_error` 42703 that hid an open circuit breaker for days.
    console.warn(`⚠ news_image_signals → HTTP ${res.status} (20361118143700 not applied?) — this check measured NOTHING`)
  } else {
    const sig = await res.json()
    const bad = Number(sig?.articles ?? 0)
    const badLinks = Number(sig?.registry_links ?? 0)
    // Local, not the global FAILED: this section's ✓ must not be suppressed by
    // an unrelated failure in an earlier one.
    let sectionOk = true

    // The seal being ATTACHED is checked separately from the count, because an
    // absent trigger and a clean corpus produce the same zero.
    if (sig?.trigger_attached === false) {
      console.error('✗ news_articles_zz_reject_non_image_url is NOT attached — image_url is unsealed')
      console.error('  A zero count below therefore proves nothing about future writes.')
      FAILED = true; sectionOk = false
    }
    if (bad > 0) {
      console.error(`✗ ${bad} news_articles store audio/video in image_url (renders a broken image; also feeds og:image)`)
      console.error('  The BEFORE trigger makes this unreachable, so a writer bypassed it —')
      console.error('  check source-* enclosure parsing, pipeline-normalize, and news_commit_staging_batch.')
      FAILED = true; sectionOk = false
    }
    if (badLinks > 0) {
      console.error(`✗ ${badLinks} image_asset_links point at non-image assets (registry renders independently of news_articles.image_url)`)
      FAILED = true; sectionOk = false
    }
    // search_documents keeps its OWN copy of image_url and is what a result card
    // renders. It self-heals through search_reindex_drain rather than being
    // repaired directly (verified on prod: 20 sampled rows went 20 → 0 through
    // one drain), so a non-zero count here is normally just lag.
    //
    // The failure worth catching is a DESYNC, not lag: articles clean, queue
    // empty, and search still serving audio. That is the shape where repairing
    // one surface hides another — `articles` reports a clean zero while every
    // search result still shows a broken image.
    const sd = Number(sig?.search_documents ?? 0)
    const queue = Number(sig?.reindex_queue_depth ?? 0)
    if (sd > 0 && bad === 0 && queue === 0) {
      console.error(`✗ ${sd} search_documents hold audio/video in image_url while news_articles is clean and the reindex queue is empty`)
      console.error('  Not drain lag — the index disagrees with its source. Re-enqueue the affected rows.')
      FAILED = true; sectionOk = false
    } else if (sd > 0) {
      console.log(`  ${sd} search_documents still carry a non-image image_url (queue depth ${queue}; expected to drain)`)
    }
    // Advisory: drains as news_sources.artwork_url fills. Never reaches zero —
    // a show that publishes no <itunes:image> has no artwork to inherit — so
    // this warns and never fails.
    const noArt = Number(sig?.podcast_without_image ?? 0)
    if (noArt > 0) {
      console.log(`  ${noArt} podcast episodes still have no artwork (news_podcast_artwork_fill drains this as shows are re-fetched)`)
    }
    if (sectionOk) {
      console.log('✓ no audio/video in news_articles.image_url; seal attached')
    }
  }
}

// ---------------------------------------------------------------------------
// §  Podcast episodes: typed correctly, and actually committing
// ---------------------------------------------------------------------------
//
// Two faults ran for months here and neither was hidden for want of data —
// both were hidden because nothing measured the right quantity.
//
//  * 5,729 episodes committed as plain ARTICLES with the audio discarded,
//    because a redefinition of news_commit_staging_batch dropped three columns
//    from its INSERT list for three weeks. The RPC was fixed at the time; the
//    rows it damaged were not, and nothing counted them for the next two months.
//  * The parser wrote a bare <guid> (`Buzzsprout-19685709`, a Megaphone UUID)
//    into news_articles.url, pipeline-validate rejected it E_INVALID_URL, and
//    the episode was destroyed — 323 of 680 podcast rejections in 30 days.
//
// The second is why the RATE is reported and not the cron's liveness: 256 of
// 265 sources reported a SUCCESSFUL fetch within 24h throughout, with
// consecutive_failures 0 on every one. Fetching worked perfectly; only the
// commit did not. A "did the job run" check is green in exactly this state.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/news_podcast_signals`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}',
  })
  if (!res.ok) {
    console.warn(`⚠ news_podcast_signals → HTTP ${res.status} (22000101100100 not applied?) — this check measured NOTHING`)
  } else {
    const sig = await res.json()
    let sectionOk = true

    // An ABSENT key is not a zero count. A sentinel deployed with a key missing
    // would otherwise report the cleanest possible corpus while checking none of it.
    for (const k of ['stranded_as_article', 'podcast_without_audio', 'episodes_staged_7d', 'episodes_committed_7d']) {
      if (!(k in sig)) {
        console.error(`✗ news_podcast_signals is missing the key \`${k}\` — that part of this check measured NOTHING`)
        FAILED = true; sectionOk = false
      }
    }

    const stranded = Number(sig?.stranded_as_article ?? 0)
    if (stranded > 0) {
      console.error(`✗ ${stranded} podcast episodes are typed as articles with no audio, while their staging row holds the URL`)
      console.error('  This is the 2026-06 commit-RPC regression recurring. Zero tolerance, no baseline.')
      FAILED = true; sectionOk = false
    }

    const noAudio = Number(sig?.podcast_without_audio ?? 0)
    if (noAudio > 0) {
      console.error(`✗ ${noAudio} rows are typed media_type='podcast' but carry no audio_url — unplayable`)
      FAILED = true; sectionOk = false
    }

    const badUrl = Number(sig?.invalid_url_rejections_7d ?? 0)
    if (badUrl > 0) {
      console.error(`✗ ${badUrl} podcast episodes were rejected E_INVALID_URL in the last 7 days`)
      console.error("  The URL ladder in source-rss-news/rss-parse.ts does not cover this host's <guid> shape.")
      FAILED = true; sectionOk = false
    }

    // The rate, reported as a PAIR. A ratio hides its denominator, and "nothing
    // was staged" and "nothing committed of what was staged" are different
    // facts that call for different action.
    const staged = Number(sig?.episodes_staged_7d ?? 0)
    const committed = Number(sig?.episodes_committed_7d ?? 0)
    if (staged > 0) {
      const pct = Math.round((committed / staged) * 100)
      const line = `  podcast commit rate: ${committed}/${staged} staged episodes (${pct}%) in the last 7 days`
      // 40% is a floor, not a target — below the measured healthy rate and well
      // above the 23% the E_INVALID_URL fault produced. It warns rather than
      // fails: the news quality gate legitimately rejects some episodes, and
      // this number moves with the corpus.
      //
      // THE HINT HAS BEEN WRONG TWICE AND THIS IS THE MEASURED ANSWER.
      //
      // v1 said "check pipeline-validate rejection reasons". Within hours of
      // the parser fix that was the wrong half: validate went to 0 rejections
      // while the rate FELL to 1%.
      //
      // v2 said the backlog was commit throughput. Also wrong — the rows were
      // never commit-eligible. `news_commit_staging_batch` requires a quality
      // verdict (the 20260902 gate), and the backlog had none: 2,103
      // content-less stubs, 1,500 already judged 'rejected'/'review', and the
      // rest simply unjudged. Commit was doing exactly what it should.
      //
      // The real ceiling is the VERDICT stage. pipeline-enrich-news runs hourly
      // at batch_size 20 = 480/day, against podcast inflow of ~4,200/day.
      // news_enrichment_signals() below is the check that actually sees this.
      console.log(
        pct < 40
          ? `${line} — LOW. The usual cause is the VERDICT stage, not commit:` +
            ` see the enrichment section below (awaiting_verdict / oldest).` +
            ` Rule out pipeline-validate rejections second.`
          : line,
      )
    } else {
      console.log('  no podcast episodes staged in the last 7 days')
    }

    const zeroShows = Number(sig?.shows_fetching_with_zero_episodes ?? 0)
    if (zeroShows > 0) {
      console.log(`  ${zeroShows} podcast shows fetch successfully but have never committed an episode`)
    }
    const noArtwork = Number(sig?.podcast_without_artwork ?? 0)
    if (noArtwork > 0) {
      console.log(`  ${noArtwork} podcast episodes still have no artwork (news_podcast_artwork_fill drains this)`)
    }

    if (sectionOk) {
      console.log('✓ podcast episodes are typed correctly and committing')
    }
  }
}

// ── News quality verdicts overwritten out of band (2026-09-13) ─────────────
//
// 88 news staging rows carried quality_status='passed' while auto_publish was
// false and auto_publish_blocked_reasons was non-empty. evaluatePublishGate
// returns 'passed' only on an EMPTY reasons list, and apply_enrichment is the
// only function in the database that can write enriched_data, so the value came
// from outside the pipeline — an ad-hoc service-role UPDATE, which flipped the
// commit gate open and published 87 off-topic PubMed/Nature abstracts.
//
// STAGING ONLY. On news_articles the same shape is legitimate: it is what
// batch_approve_safe_news writes when a human approves despite the reasons, and
// there are 5,930 such rows. A zero-invariant on the article column would fire
// on every one of them.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/news_quality_verdict_signals`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}',
  })
  if (!res.ok) {
    // An absent sentinel and a clean corpus both produce silence. Say which.
    console.warn(`⚠ news_quality_verdict_signals → HTTP ${res.status} (41000101100000 not applied?) — this check measured NOTHING`)
  } else {
    const sig = await res.json()
    let sectionOk = true

    // Positive control before either count: zero rows scanned, or an audit that
    // no longer records this stage, makes both invariants trivially satisfied.
    const scanned = Number(sig?.rows_scanned ?? 0)
    const withAudit = Number(sig?.with_gate_audit ?? 0)
    if (scanned === 0) {
      console.error('✗ news_quality_verdict_signals scanned 0 staging rows — the invariants below are vacuous')
      FAILED = true; sectionOk = false
    } else if (withAudit === 0) {
      console.error('✗ no news staging row has a quality-enhance audit verdict — the comparison has no left-hand side')
      console.error('  Check that apply_enrichment still writes enrichment_audit with stage=\'quality-enhance\'.')
      FAILED = true; sectionOk = false
    } else if (Number(sig?.claiming_gate ?? 0) === 0) {
      // Both invariants only look at rows claiming the LLM gate's own
      // quality_pipeline_version, so that a DECLARED deterministic verdict
      // (podcast-deterministic.v1) is not reported as an out-of-band flip. If
      // nothing claims the gate's version any more, they are scoped to the empty
      // set and would report a clean zero forever.
      console.error("✗ no news staging row claims quality_pipeline_version 'news-quality.2026.04.27.0' — both invariants are scoped to nothing")
      console.error('  The gate version was probably bumped; update the sentinel to match.')
      FAILED = true; sectionOk = false
    }

    const overwritten = Number(sig?.verdict_overwritten ?? 0)
    if (overwritten > 0) {
      console.error(`✗ ${overwritten} news staging rows carry a quality_status the gate never issued (disagrees with enrichment_audit)`)
      console.error('  Only apply_enrichment can write enriched_data, so this is a writer outside the pipeline.')
      console.error('  A flip to \'passed\' opens the commit gate: these rows publish without a verdict.')
      FAILED = true; sectionOk = false
    }
    const contradictory = Number(sig?.passed_with_blocked_reasons ?? 0)
    if (contradictory > 0) {
      console.error(`✗ ${contradictory} news staging rows say quality_status='passed' while carrying auto_publish_blocked_reasons`)
      console.error('  evaluatePublishGate returns \'passed\' only when blockedReasons is empty — self-contradictory by construction.')
      FAILED = true; sectionOk = false
    }

    // Advisory: the staging row outlived its audit rows (ingestion_staging_retention
    // is 90 days and cascades), or predates stage-level auditing. Unverifiable,
    // not wrong — and it bounds how far back the two invariants can see.
    const blind = Number(sig?.unverifiable_no_audit ?? 0)
    if (blind > 0) {
      console.log(`  ${blind} news staging rows have no quality-enhance audit row (aged out under 90-day retention) — outside this check's reach`)
    }
    if (sectionOk) {
      console.log(`✓ news quality verdicts agree with enrichment_audit (${withAudit}/${scanned} verifiable)`)
    }
  }
}

// ---------------------------------------------------------------------------
// §  News enrichment: the verdict stage, which is where news rows actually die
// ---------------------------------------------------------------------------
//
// A news row cannot commit without a quality verdict — news_commit_staging_batch
// has required one since 20260902, because 346 UNJUDGED articles had published
// indexable and nothing revisited them. That gate is correct.
//
// The verdict comes from pipeline-enrich-news, and it starved for four months
// with EVERY EXISTING SIGNAL GREEN: the cron ran every hour on schedule, every
// circuit breaker was closed with failure_count 0, llm_budget showed headroom
// (159 of 600 spent), and `disposition='pending'` reads as "in flight".
// pipeline_hygiene_stats().stale_pending_by_entity warns at 3,500 rows per
// target_table and this sat at ~2,300 — UNDER the floor, for months.
//
// Nothing was broken. The stage ran 480 times a day against ~4,200 rows of
// inflow, and nothing anywhere compared those two numbers. So this section
// compares them, and reports the AGE of the head of the queue — because a deep
// queue that drains in hours is a legitimate import and a shallow one that
// never drains is not, and depth alone cannot tell them apart.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/news_enrichment_signals`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}',
  })
  if (!res.ok) {
    console.warn(`⚠ news_enrichment_signals → HTTP ${res.status} (50000301100200 not applied?) — this check measured NOTHING`)
  } else {
    const sig = await res.json()
    let sectionOk = true

    for (const k of ['staged_24h', 'verdicts_24h', 'awaiting_verdict', 'oldest_awaiting_verdict_hours']) {
      if (!(k in sig)) {
        console.error(`✗ news_enrichment_signals is missing the key \`${k}\` — that part of this check measured NOTHING`)
        FAILED = true; sectionOk = false
      }
    }

    // AGE **AND** INABILITY TO DRAIN. Age alone was the first version of this
    // check and it cried wolf on its own first run: a queue clearing at
    // 700/hour still reports a 2,969-hour oldest row until the last May
    // straggler goes, so it would have failed CI permanently on a pipeline
    // that had just been fixed. A check that is always red is one people
    // learn to scroll past — the same lesson as the dedup backlog, where
    // keying on the OLDEST open pair fired on every correct deploy.
    //
    // The real fault is a queue that CANNOT clear, so the age only counts when
    // there is more than a day of work backed up behind it. Measured at the
    // moment of writing: awaiting 488 against 2,514 verdicts/24h — drains in
    // hours, correctly silent. During the starvation it was ~2,300 against
    // 480/day, which trips both halves.
    const oldestH = Number(sig?.oldest_awaiting_verdict_hours ?? 0)
    const awaiting = Number(sig?.awaiting_verdict ?? 0)
    const verdicts24h = Number(sig?.verdicts_24h ?? 0)
    if (oldestH > 72 && awaiting > verdicts24h) {
      console.error(`✗ ${awaiting} news rows await a quality verdict (oldest ${oldestH}h) against only ${verdicts24h} verdicts in 24h`)
      console.error('  More than a day of work queued behind an old head: the queue cannot clear.')
      console.error('  Without a verdict a row can never commit. Check pipeline-enrich-news throughput vs inflow.')
      FAILED = true; sectionOk = false
    } else if (oldestH > 72) {
      console.log(`  oldest row awaiting a verdict is ${oldestH}h (${awaiting} waiting, ${verdicts24h} verdicts/24h — draining)`)
    }

    // CAPACITY vs INFLOW, as a pair. This is the comparison nothing was making.
    const staged = Number(sig?.staged_24h ?? 0)
    const verdicts = Number(sig?.verdicts_24h ?? 0)
    if (staged > 0) {
      const line = `  verdict capacity: ${verdicts} verdicts / ${staged} rows staged in 24h`
      console.log(verdicts < staged / 2
        ? `${line} — the verdict stage is running at under half of inflow; the queue grows`
        : line)
    }

    // A failed enrichment is terminal by default — nothing re-examines it, so
    // a row with real content parked here is lost, not queued.
    const failedWithContent = Number(sig?.failed_with_content ?? 0)
    if (failedWithContent > 0) {
      console.log(`  ${failedWithContent} rows with real content are parked at enrichment_status='failed' (terminal; nothing retries them)`)
    }

    // An error message is a record of the past, not a property of the row:
    // news_fulltext_backfill fills content in AFTER a "content-less" failure.
    const staleLabel = Number(sig?.stale_failure_label ?? 0)
    if (staleLabel > 0) {
      console.error(`✗ ${staleLabel} rows are labelled "content-less stub" but now carry real content`)
      console.error('  news_fulltext_backfill healed them after the failure and nothing re-queued them.')
      FAILED = true; sectionOk = false
    }

    // Podcasts have a deterministic verdict path and should never queue here.
    const podcastsWaiting = Number(sig?.podcasts_awaiting_verdict ?? 0)
    if (podcastsWaiting > 200) {
      console.error(`✗ ${podcastsWaiting} podcast episodes are awaiting a quality verdict`)
      console.error('  run_podcast_deterministic_verdict should clear these without an LLM — is its cron running?')
      FAILED = true; sectionOk = false
    }

    if (sectionOk) {
      console.log('✓ news rows are getting quality verdicts and the queue is draining')
    }
  }
}

// ---------------------------------------------------------------------------
// §  Inline glossary links in body prose
// ---------------------------------------------------------------------------
//
// `glossary_link_terms` is the human-reviewed vocabulary of surface forms that
// may become links inside body text. Nothing about it is safe by default:
// matching every active tag name against 800 city descriptions linked the tag
// literally named `A` on 747 of them, and put the ADULT tags `Middle`, `Public`
// and `Offering` into ordinary travel copy. Same defect class as the alias
// auto-tagging incident ('culture' → Crops on 2,609 articles).
//
// Standalone RPC rather than a key on tag_hygiene_stats(), for the reason the
// news/venue/event signals are separate: restating that body to add a counter is
// a merge-collision surface.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/glossary_link_signals`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}',
  })
  if (!res.ok) {
    // A failed probe must SAY it failed rather than fall through to a default —
    // the shape that hid an open circuit breaker for days behind a 42703.
    console.warn(`⚠ glossary_link_signals → HTTP ${res.status} (20600101100100 not applied?) — this check measured NOTHING`)
  } else {
    const sig = await res.json()
    let sectionOk = true

    // Checked separately from every count below: a dropped view and a clean
    // corpus both make the violations zero.
    if (sig?.view_present === false) {
      console.error('✗ glossary_link_terms_public is MISSING — every renderer reads it, so all inline links are silently off')
      FAILED = true; sectionOk = false
    }

    const zeroInvariants = [
      ['dead_link_terms', 'active terms point at a deprecated/merged/deleted tag — dead links in body prose'],
      ['adult_or_gated_terms', 'active terms are adult or anon-gated — an inline link has no affirmation step'],
      ['definitionless_terms', 'active terms point at an entry with no definition'],
      ['short_surface_forms', 'active terms are shorter than 3 characters (the tag named "A" matched 93% of city descriptions)'],
      ['reasonless_rejections', 'rejected terms carry no reason, so the next reviewer re-litigates them'],
    ]
    for (const [key, why] of zeroInvariants) {
      if (!(key in (sig ?? {}))) {
        console.warn(`⚠ glossary_link_signals has no '${key}' key — that check measured NOTHING`)
        continue
      }
      const n = Number(sig[key] ?? 0)
      if (n > 0) {
        console.error(`✗ ${n} ${why}`)
        FAILED = true; sectionOk = false
      }
    }

    // Advisory: a deindexed target still reads fine for a human, it just passes
    // no crawl equity — which is half the reason this feature exists.
    const deindexed = Number(sig?.deindexed_terms ?? 0)
    if (deindexed > 0) {
      console.log(`  ${deindexed} active terms point at a deindexed entry (link works for readers, passes no crawl equity)`)
    }

    // Coverage is reported, never failed on: the vocabulary ships EMPTY by
    // design and grows only as a human reviews candidates. Stating the numbers
    // is what stops "0 violations" reading as "the feature is live".
    const active = Number(sig?.terms_active ?? 0)
    const candidates = Number(sig?.terms_candidate ?? 0)
    if (active === 0) {
      console.log(`  glossary link vocabulary is EMPTY — no prose links anywhere yet (${candidates} candidates awaiting review)`)
    } else {
      console.log(`  ${active} active link terms, ${candidates} candidates awaiting review`)
    }

    if (sectionOk) console.log('✓ glossary link vocabulary clean (no dead, adult, gated or definitionless terms)')
  }
}

// ---------------------------------------------------------------------------
// §  Glossary publication roles
// ---------------------------------------------------------------------------
//
// These are zero-tolerance publication invariants, separate from the editorial
// backlog. A large review queue is work; a utility facet published as an
// article or an indexable article with no canonical summary is a regression.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/tag_publication_signals`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}',
  })
  if (!res.ok) {
    console.warn(`⚠ tag_publication_signals → HTTP ${res.status} (99991789916000 not applied?) — this check measured NOTHING`)
  } else {
    const sig = await res.json()
    let sectionOk = true
    const zeroInvariants = [
      ['active_without_role', 'active tag(s) have no publication role'],
      ['utility_indexable', 'utility tag(s) are indexable as glossary articles'],
      ['redirect_indexable', 'entity redirect tag(s) compete with canonical entity pages'],
      ['redirect_missing_canonical_target', 'entity redirect tag(s) have no reviewed canonical target'],
      ['entity_kind_published_as_article', 'person/place tag(s) are published as glossary articles'],
      ['restoration_candidate_indexable', 'restoration candidate tag(s) are indexable before review'],
      ['restoration_candidate_in_public_search', 'restoration candidate tag(s) leaked into public search'],
      ['article_indexable_without_canonical_description', 'indexable article(s) have no canonical description'],
      ['article_indexable_without_prose_review', 'indexable article(s) have no recorded prose review'],
      ['article_indexable_without_source_review', 'indexable high-risk article(s) lack an authoritative source decision'],
      ['article_indexable_without_ontology_decision', 'indexable article(s) have no ontology decision'],
      ['article_indexable_without_localisation_decision', 'indexable article(s) have no localisation decision'],
      ['article_without_primary_category', 'article-role tag(s) have no primary category'],
    ]
    for (const [key, why] of zeroInvariants) {
      if (!(key in (sig ?? {}))) {
        console.warn(`⚠ tag_publication_signals has no '${key}' key — that check measured NOTHING`)
        sectionOk = false
        continue
      }
      const n = Number(sig[key] ?? 0)
      if (n > 0) {
        console.error(`✗ ${n} ${why}`)
        FAILED = true; sectionOk = false
      }
    }
    if (sectionOk) console.log('✓ glossary publication roles and article gates are clean')
  }
}

// ---------------------------------------------------------------------------
// §  Tag category representations
// ---------------------------------------------------------------------------
//
// A tag states its category in THREE places and each reader surface reads a
// DIFFERENT one: `/tags/:slug` renders the is_primary JUNCTION, the search
// facet renders the denormalised TEXT, and `category_id` is the lever that
// drives both. Nothing checked category_id -> JUNCTION, which is the only
// direction that blanks the breadcrumb on the page.
//
// That is how 195 active tags ended up categorised in site search and showing
// no category at all on their own page, while `tag_hygiene_stats()` read
// clean: its `uncategorized_active` counts `category_id IS NULL` (the
// representation the page does not render, reading 10) and its
// `denorm_category_missing` checks the opposite direction. Same shape as the
// sentinel once hardcoded to `slug=eq.search_reindex_drain`.
//
// The cause was the producer, not the data: both sync triggers were
// UPDATE-only, so a tag INSERTed with `category_id` set minted no junction
// row — and a control probe on prod showed it got no TEXT and `is_adult=false`
// either, i.e. a new kink-category tag was created UN-GATED. Hence
// `insert_trigger_sealed` is checked structurally: a zero gap count the day
// after someone re-creates a trigger without INSERT is not health.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/tag_category_signals`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}',
  })
  if (!res.ok) {
    // A failed probe must SAY it failed rather than fall through to a default.
    console.warn(`⚠ tag_category_signals → HTTP ${res.status} (50700101100100 not applied?) — this check measured NOTHING`)
  } else {
    const sig = await res.json()
    let sectionOk = true

    // Denominator before any violation count: zero violations across zero tags
    // is a broken probe, not a clean glossary.
    const active = Number(sig?.active_tags ?? 0)
    if (active === 0) {
      console.warn('⚠ tag_category_signals reports ZERO active tags — the probe is measuring nothing, not passing')
      sectionOk = false
    }

    const zeroInvariants = [
      ['category_id_without_junction', 'active tag(s) carry a category_id with no primary junction row — /tags/:slug shows NO category while search shows one'],
      ['junction_disagrees_with_category_id', 'active tag(s) whose primary junction contradicts category_id — the page and the lever disagree'],
      ['junction_without_category_id', 'active tag(s) have a primary junction but a NULL category_id — the lever cannot move the page'],
    ]
    for (const [key, why] of zeroInvariants) {
      if (!(key in (sig ?? {}))) {
        console.warn(`⚠ tag_category_signals has no '${key}' key — that check measured NOTHING`)
        sectionOk = false
        continue
      }
      const n = Number(sig[key] ?? 0)
      if (n > 0) {
        console.error(`✗ ${n} ${why}`)
        FAILED = true; sectionOk = false
      }
    }

    // Structural. Without the INSERT arm the gap regrows at the rate new tags
    // are minted, and new adult-category tags are created un-gated.
    if (!('insert_trigger_sealed' in (sig ?? {}))) {
      console.warn("⚠ tag_category_signals has no 'insert_trigger_sealed' key — the producer seal measured NOTHING")
      sectionOk = false
    } else if (sig.insert_trigger_sealed !== true) {
      console.error('✗ a tag category sync trigger does not fire on INSERT — the junction gap will regrow silently')
      FAILED = true; sectionOk = false
    }

    // ADVISORY, non-zero by design (22 rows). Adult vocabulary filed under a
    // non-adult category, where the hand-set is_adult flag is CORRECT and
    // `unified_tags_recompute_is_adult()` — which derives from the category
    // alone and knows nothing of an override — would destroy it on the next
    // junction write. Printed WITH the slugs so a NEW one is distinguishable
    // from the known cohort rather than hidden in a count. Gating would ship
    // red on arrival, the cry-wolf shape already removed from the dedup rule.
    const ov = Number(sig?.is_adult_override ?? 0)
    if (ov > 0) {
      const ex = Array.isArray(sig?.is_adult_override_examples) ? sig.is_adult_override_examples : []
      console.log(`  ${ov} tag(s) carry an is_adult flag the category-only derivation would overwrite (gating is correct; the rule has no override)`)
      if (ex.length) console.log(`      ${ex.join(', ')}`)
    }

    const uncat = Number(sig?.uncategorized_active_nonfacet ?? 0)
    if (uncat > 0) {
      console.log(`  ${uncat} active non-facet tag(s) have no category in any representation`)
    }

    if (sectionOk) console.log(`✓ tag category representations agree (${active} active tags, producer sealed on INSERT)`)
  }
}

// ---------------------------------------------------------------------------
// §  Tag merge graph
// ---------------------------------------------------------------------------
//
// A merge mints a redirect from the loser's slug to the winner's page, so a
// winner that is not ACTIVE is a redirect to a page that does not render.
// Nothing checked this until 50400101100300: tag_hygiene_stats() has
// redirect_to_non_canonical (which reads the redirect TABLE, not the merge
// graph) and merged_but_not_status_merged (which reads the LOSER's status,
// never the target's).
//
// It was found by following ONE term. `hpv` was a merge target that had itself
// been deprecated, so every HPV row in the glossary resolved to a page that
// does not render — on a platform where HPV is the cause of almost all anal
// cancer. Measured at the time: 8 merges pointed at a deprecated row and 5 at
// another merged row.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/tag_merge_graph_signals`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}',
  })
  if (!res.ok) {
    // A failed probe must SAY it failed rather than fall through to a default.
    console.warn(`⚠ tag_merge_graph_signals → HTTP ${res.status} (50400101100300 not applied?) — this check measured NOTHING`)
  } else {
    const sig = await res.json()
    let sectionOk = true

    // Reported before any violation count: four zeroes because the corpus holds
    // no merges at all must never read as a clean merge graph.
    const total = Number(sig?.merges_total ?? 0)
    if (total === 0) {
      console.warn('⚠ tag_merge_graph_signals reports ZERO merges — the probe is measuring nothing, not passing')
      sectionOk = false
    }

    // Structural. A chain, a dangling uuid and a self-redirect are never
    // correct, and 50400101100100 drove all three to zero.
    const zeroInvariants = [
      ['target_merged', 'merge(s) point at another MERGED row — a redirect to a redirect'],
      ['target_missing', 'merge(s) point at a row that no longer exists — a dangling uuid'],
      ['self_merged', 'row(s) are merged into themselves'],
    ]
    for (const [key, why] of zeroInvariants) {
      if (!(key in (sig ?? {}))) {
        console.warn(`⚠ tag_merge_graph_signals has no '${key}' key — that check measured NOTHING`)
        continue
      }
      const n = Number(sig[key] ?? 0)
      if (n > 0) {
        console.error(`✗ ${n} ${why}`)
        FAILED = true; sectionOk = false
      }
    }

    // ADVISORY, and non-zero by design. Six targets are deprecated rows that
    // each need their own editorial decision, named in 50400101100100's header.
    // Gating here would ship red on arrival — the cry-wolf shape already removed
    // once from the dedup backlog rule — so it prints, with the pairs, so a NEW
    // one is distinguishable from the six known ones rather than hidden in a count.
    const dep = Number(sig?.target_deprecated ?? 0)
    if (dep > 0) {
      const ex = Array.isArray(sig?.deprecated_examples) ? sig.deprecated_examples : []
      console.log(`  ${dep} merge(s) point at a DEPRECATED row (redirect renders nothing until the target is revived or repointed)`)
      for (const pair of ex) console.log(`      ${pair}`)
    }

    if (sectionOk) console.log(`✓ tag merge graph clean (${total} merges, no chains, dangling or self-merges)`)
  }
}

// ---------------------------------------------------------------------------
// §  Styleguide & Tone of Voice
// ---------------------------------------------------------------------------
//
// Two halves, because the two ways this subsystem fails live in different
// places.
//
// DATABASE half: styleguide_signals() checks the PUBLISHED PROMPT ITSELF, not
// row counts. That distinction is the whole reason it exists — the `()` and
// `-> ""` artifacts that shipped in v1.0.0 survived twenty green structural
// tests, every one of which parsed the migration source and none of which
// looked at the compiled output.
//
// REPO half: adoption. The system's entire value is that pipelines read the
// published voice instead of each restating a private one, and on the day it
// shipped exactly zero edge functions imported `voice-style.ts`. Nothing in the
// database can see that — it is a fact about the source tree — so it is counted
// here. The precedent for why this matters is the Village Truth Engine, whose
// relink batch shipped with no cron and no registry row and sat dead long
// enough that 21 of 47,815 events carried a village.
{
  console.log('')
  console.log('§ Styleguide & voice')

  const res = await fetch(`${BASE}/rest/v1/rpc/styleguide_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })

  if (!res.ok) {
    console.warn(`⚠ styleguide_signals → HTTP ${res.status} (RPC missing? migration 20460318142900)`)
    console.warn('  This check measured NOTHING — it did not pass.')
  } else {
    const sg = (await res.json()) ?? {}

    // NULL, not zero. "Nothing is published" and "a styleguide with no rules"
    // must not look the same here: the first means every pipeline is silently
    // on its compiled-in fallback.
    if (sg.active_version == null) {
      console.error('✗ no styleguide version is published — every consumer is on its fallback copy')
      FAILED = true
    } else {
      // Zero-invariants. Each is backed by a CHECK constraint, so a non-zero
      // value means the constraint was dropped, not that one row slipped past.
      const zeroChecks = [
        ['binding_rules_without_reason', 'MUST/NEVER rule(s) state no reason'],
        ['rules_with_unknown_scope',     'rule(s) carry an applies_to value outside the vocabulary'],
        ['empty_wrapper_artifacts',      'empty-wrapper artifact(s) in the published prompt (strip_fence lost STRICT?)'],
      ]
      for (const [key, label] of zeroChecks) {
        const n = Number(sg[key] ?? 0)
        if (n > 0) {
          console.error(`✗ ${n} ${label}`)
          FAILED = true
        }
      }

      // The fence is what separates editor data from the fixed frame. Anything
      // other than exactly one pair means a row escaped its block, or the
      // compiler changed shape and every injection guarantee is void.
      const begin = Number(sg.fence_begin_count ?? 0)
      const end = Number(sg.fence_end_count ?? 0)
      if (begin !== 1 || end !== 1) {
        console.error(`✗ published prompt fence is not exactly one pair (BEGIN ${begin}, END ${end})`)
        FAILED = true
      }
      if (sg.has_non_negotiables === false) {
        console.error('✗ the published prompt has lost its non-negotiables')
        FAILED = true
      }

      // Advisory. A draft in progress is normal; a draft in progress for a
      // fortnight means the standard people read is not the one the pipelines
      // run on, which is the problem this system was built to end.
      if (sg.unpublished_drift === true) {
        console.log(`  editorial rows differ from published v${sg.active_version} — unpublished changes are pending`)
      }

      console.log(
        `✓ styleguide v${sg.active_version}: ${sg.active_rules} rules, ${sg.active_terms} terms, ` +
        `${sg.active_examples} examples (${sg.versions_kept} versions, ${sg.audit_rows} audit rows)`,
      )
    }
  }

  // Adoption — a source-tree fact, so it is measured from the source tree.
  const { readdirSync, readFileSync, statSync } = await import('node:fs')
  const { join } = await import('node:path')
  const FN_ROOT = 'supabase/functions'
  let consumers = []
  try {
    for (const dir of readdirSync(FN_ROOT)) {
      const full = join(FN_ROOT, dir)
      if (!statSync(full).isDirectory()) continue
      // Underscore dirs are not deployable functions — the deploy workflow
      // skips them for the same reason. Without this, `_shared` counts itself:
      // voice-style.test.ts imports the module it tests, which would let this
      // check report adoption while no pipeline had actually adopted anything.
      if (dir.startsWith('_')) continue
      for (const file of readdirSync(full)) {
        if (!file.endsWith('.ts')) continue
        const body = readFileSync(join(full, file), 'utf8')
        // The import, not the word: a mention in a comment is not adoption.
        if (/from\s+['"][^'"]*voice-style\.ts['"]/.test(body)) {
          consumers.push(dir)
          break
        }
      }
    }
  } catch {
    console.warn('⚠ could not read supabase/functions — adoption not measured (this is not a pass)')
    consumers = null
  }

  if (consumers !== null) {
    if (consumers.length === 0) {
      console.error('✗ nothing imports _shared/voice-style.ts — the styleguide is published but no pipeline reads it')
      console.error('  A voice standard no generator consumes is documentation, not a standard.')
      console.error('  Adoption order: docs/architecture/styleguide-voice-system.md')
      FAILED = true
    } else {
      console.log(`✓ ${consumers.length} edge function(s) consume the published voice: ${[...new Set(consumers)].sort().join(', ')}`)
    }
  }

  // CORPUS half: does the content we publish agree with the standard we publish?
  // Advisory on the counts, hard on a broken probe. A backlog of known editorial
  // debt is depth, not a regression — the same split the embedding drain uses
  // (warn on depth, fail on liveness). But an empty corpus, a vocabulary that
  // failed to load and a genuinely clean corpus all return the same reassuring
  // zero, so rows_scanned and phrases_active are checked separately.
  {
    const res = await fetch(`${BASE}/rest/v1/rpc/styleguide_content_drift`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: '{}',
    })

    if (!res.ok) {
      console.warn(`⚠ styleguide_content_drift → HTTP ${res.status} (RPC missing? migration 20470922084700)`)
      console.warn('  This check measured NOTHING — it did not pass.')
    } else {
      const d = (await res.json()) ?? {}
      const scanned = Number(d.rows_scanned ?? 0)
      const phrases = Number(d.phrases_active ?? 0)

      if (scanned === 0 || phrases === 0) {
        console.error(`✗ content-drift probe is broken: scanned ${scanned} rows against ${phrases} phrases`)
        console.error('  A probe that looked at nothing must never be read as a clean corpus.')
        FAILED = true
      } else {
        const total = Number(d.total_flagged ?? 0)
        const surfaces = Object.entries(d.by_surface ?? {}).sort((a, b) => b[1] - a[1])
        const top = Object.entries(d.by_phrase ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 5)
        console.log(
          `  voice drift: ${total} of ${scanned} own-voice rows match an avoid phrase (${phrases} phrases active)`,
        )
        if (surfaces.length) {
          console.log(`    by surface: ${surfaces.map(([k, v]) => `${k} ${v}`).join(', ')}`)
        }
        if (top.length) {
          console.log(`    most common: ${top.map(([k, v]) => `"${k}" ${v}`).join(', ')}`)
        }
      }
    }
  }
}

// ── Analytics hygiene (2026-09-12) ────────────────────────────────────────
//
// The whole analytics layer ran wrong for months with nothing watching it: an
// ungated React tracker carried 98.9% of all sessions past a consent gate the
// Cookie policy promised, every page view was recorded twice, a client-side
// scroll-spy loop produced 59% of all traffic, and there was no retention of
// any kind on a 1,248 MB schema inside a 14 GB database.
//
// sessions_null_country_pct_24h is the check that would have caught the first
// of those on day one. `country` is attached ONLY by functions/api/track.ts,
// which only runs because public/umami.js was injected, which only happens
// after explicit consent — so a high null rate means a writer found its way
// around the gate again. Baseline before the fix: 99.9%.
//
// Standalone RPC rather than a key on pipeline_hygiene_stats(): adding one
// there means restating that function's whole body, which is a merge-collision
// surface (same reason news_image_signals and venue_dup_signals are separate).
{
  const res = await fetch(`${BASE}/rest/v1/rpc/analytics_hygiene_stats`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}',
  })
  if (!res.ok) {
    // A failed probe must SAY it failed. Falling through to a default would
    // report a clean layer on the strength of never having looked.
    console.warn(`⚠ analytics_hygiene_stats → HTTP ${res.status}`)
    console.warn('  This check measured NOTHING — it did not pass.')
    // The first cause this ever had was NOT a missing migration, and the hint
    // that used to sit here ("20700301100500 not applied?") cost a session:
    // the migration was applied and the function was healthy — it just took
    // 10.3s against the 8s statement_timeout `service_role` inherits from
    // `authenticator`, so PostgREST cancelled it and answered 500. Check the
    // timing before the deployment (60000101100000 added the index that fixed it).
    if (res.status >= 500) {
      console.warn('  A 500 here is usually a TIMEOUT, not a missing function: service_role')
      console.warn('  inherits statement_timeout=8s. Time it directly —')
      console.warn('    explain analyze select public.analytics_hygiene_stats();')
      console.warn('  — before concluding the migration is missing.')
    }
  } else {
    const a = await res.json()
    let sectionOk = true

    if (a?.probe_ok !== true) {
      console.error('✗ analytics_hygiene_stats did not report probe_ok — the sentinel itself is broken')
      FAILED = true; sectionOk = false
    }

    // Consent. The single most important number in this section.
    //
    // Threshold, not zero: real visitors behind privacy proxies and some
    // corporate egress arrive without a usable cf.country, so a small null
    // share is normal. 20% is far above that and far below the 99.9% a
    // bypassed gate produces — the two states are not close together, which is
    // what makes a threshold safe here.
    const nullPct = a?.sessions_null_country_pct_24h
    const sessions = Number(a?.sessions_24h ?? 0)
    if (sessions === 0) {
      // Not a pass: zero sessions in 24h on a live site is itself a finding,
      // and it makes every percentage below undefined.
      console.warn('⚠ no umami sessions in the last 24h — the consent check has nothing to measure')
    } else if (nullPct == null) {
      console.error('✗ sessions_null_country_pct_24h is null with sessions present — the sentinel is miscomputing')
      FAILED = true; sectionOk = false
    } else if (Number(nullPct) > 20) {
      console.error(`✗ ${nullPct}% of umami sessions in 24h have no country (${a.sessions_null_country_24h}/${sessions})`)
      console.error('  country is attached only by the consent-gated /api/track path, so this means a')
      console.error('  writer is reaching umami-analytics directly. Check for a re-added tracker')
      console.error('  component or a direct supabase.functions.invoke (eslint: no-ungated-analytics).')
      FAILED = true; sectionOk = false
    }

    // One page view, one row.
    const dupes = Number(a?.duplicate_pageview_groups_24h ?? 0)
    if (dupes > 0) {
      console.error(`✗ ${dupes} page views recorded more than once in the same second (24h)`)
      console.error('  A second emitter is live — either another history patch or a parallel tracker.')
      FAILED = true; sectionOk = false
    }

    // A reader does not view one page 50 times a day.
    const bursts = Number(a?.burst_sessions_24h ?? 0)
    if (bursts > 0) {
      console.error(`✗ ${bursts} sessions emitted 50+ page views in 24h — a client-side loop or an automated client`)
      console.error('  Previously: the editorial scroll-spy writing ?section= on a 300ms debounce.')
      FAILED = true; sectionOk = false
    }

    // Preview aliases and localhost are not traffic.
    const foreignHosts = Number(a?.foreign_hostname_sessions_24h ?? 0)
    if (foreignHosts > 0) {
      console.error(`✗ ${foreignHosts} sessions in 24h came from a hostname that is not the live site`)
      console.error('  track_umami_event refuses these, so something is writing past it.')
      FAILED = true; sectionOk = false
    }

    // Retention REGISTERED is not retention RUNNING. Both are checked, because
    // a scheduled job that never deletes anything is the failure this repo has
    // hit repeatedly.
    const scheduled = Number(a?.retention_jobs_scheduled ?? 0)
    if (scheduled < 2) {
      console.error(`✗ only ${scheduled}/2 analytics retention jobs are in pg_cron`)
      console.error('  Expected umami_retention and user_events_retention (migration 20700301100100).')
      FAILED = true; sectionOk = false
    }
    const stale = Number(a?.events_older_than_100d ?? 0)
    if (scheduled >= 2 && stale > 100000) {
      // 100 days against a 90-day window leaves room for the batch cap to catch
      // up; a six-figure residue means it is not catching up at all.
      console.error(`✗ ${stale} umami events are older than 100 days despite a 90-day retention job`)
      console.error('  The job is scheduled but not keeping up — raise p_limit or check its run history.')
      FAILED = true; sectionOk = false
    }

    // Silence is not health. A telemetry table with no rows in 24h is a dead
    // writer or a rejected row, and both look exactly like "nobody visited"
    // (docs/audits/2026-08-21-signup-consent-gap.md).
    for (const [key, label] of [
      ['page_views_24h', 'umami page views'],
      ['user_events_24h', 'user_events'],
      ['search_queries_24h', 'search_queries'],
    ]) {
      if (Number(a?.[key] ?? 0) === 0) {
        console.error(`✗ zero ${label} in the last 24h — a writer is dead or its rows are being rejected`)
        console.error('  A zero here is not a measurement until the row is proven writable.')
        FAILED = true; sectionOk = false
      }
    }

    if (sectionOk) {
      const mb = Math.round(Number(a?.website_event_bytes ?? 0) / 1048576)
      console.log(
        `✓ analytics hygiene: ${sessions} sessions/24h, ${nullPct}% without country, ` +
        `0 duplicates, 0 bursts, ${a.website_event_rows} events (${mb} MB)`,
      )
    }
  }
}

// event_schedule_signals — the schedule -> event_dates derivation.
//
// STANDALONE, like event_dup_signals/venue_dup_signals and for the same reason:
// pipeline_hygiene_stats is a long CREATE OR REPLACE and adding a key there means
// restating every other one by hand — a merge-collision surface.
//
// `schedules_total` IS THE POSITIVE CONTROL and is printed even when everything is
// zero. Every invariant below is also satisfied by a corpus with no schedules at all
// and by a derive job that has never run, and those are three different situations.
// Until part 3 lands a writer, the honest reading of this block is "0 schedules, so
// nothing to derive" — NOT "the index is healthy".
//
// A FAILED PROBE IS REPORTED, NEVER SWALLOWED: an unreachable RPC must not read the
// same as a clean index.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/event_schedule_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!res.ok) {
    console.warn(`⚠ event_schedule_signals → HTTP ${res.status} (RPC missing? migration 20750101100100)`)
    console.warn('  This check measured NOTHING — it did not pass.')
  } else {
    const sig = (await res.json()) ?? {}
    if (sig?.probe_ok !== true) {
      console.error('✗ event_schedule_signals did not report probe_ok — the probe is broken')
      FAILED = true
    } else {
      const schedules = Number(sig.schedules_total ?? 0)
      const stale = Number(sig.stale_rows ?? 0)
      const orphan = Number(sig.orphan_generated_rows ?? 0)
      const beyond = Number(sig.beyond_horizon ?? 0)
      const noDates = Number(sig.expandable_rules_with_no_dates ?? 0)

      // Zero-invariants. Each is a different failure of the derive chain, so they
      // are reported separately rather than summed into one number.
      if (stale > 0) {
        console.error(`✗ ${stale} event_dates row(s) were built from a rule that has since changed`)
        console.error('  The derive job is dead or wedged. Run: select public.run_event_dates_rebuild(500);')
        FAILED = true
      }
      if (orphan > 0) {
        console.error(`✗ ${orphan} generated event_dates row(s) whose event no longer has a schedule`)
        FAILED = true
      }
      if (beyond > 0) {
        console.error(`✗ ${beyond} event_dates row(s) past the 18-month horizon — the cap leaked`)
        FAILED = true
      }

      // Advisory: a rule that claims to repeat but produced nothing is either an
      // expander bug or a window that has closed. Worth a look, not a red build.
      if (noDates > 0) {
        console.warn(`⚠ ${noDates} schedule(s) with weekly/extra entries expanded to no dates`)
      }

      if (!stale && !orphan && !beyond) {
        const kinds = Object.entries(sig.schedules_by_kind ?? {})
          .map(([k, v]) => `${k} ${v}`)
          .join(', ')
        console.log(
          `✓ Event schedules: ${schedules} rule(s)${kinds ? ` (${kinds})` : ''}, ` +
            `${Number(sig.dates_total ?? 0)} derived date(s) ` +
            `(${Number(sig.dates_confirmed ?? 0)} confirmed), 0 stale`,
        )
        if (schedules === 0) {
          console.log('  No schedules exist yet — the zeroes above are absence, not health.')
        }
      }
    }
  }
}

// 15. The content revision trail (2026-09-13).
//
//     Versioning existed twice before this and neither instance worked, which is
//     the whole reason this section exists. `admin_edit_log`: 0 rows in its
//     entire life, because RLS was enabled with a SELECT-only policy and the
//     client swallowed the denial in a bare catch. `cms_revisions`: 28 rows over
//     seven months across 4 of 26 content types, max revision_number 1 on every
//     one of them. Nothing anywhere said so, for months.
//
//     So the thing to check is not "are there revisions" — it is "is the trail
//     ATTACHED". An unattached trigger and a quiet week both produce zero, and
//     that is exactly the accessibility_contradictions lesson: a check that
//     reports one number for both reads a dead trail as a clean one.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/content_revision_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!res.ok) {
    // 404 is the undeployed window: the nightly run checks out main and calls
    // the LIVE backend, so between a merge and its migration applying the RPC
    // legitimately does not exist yet. Anything else means the gauge could not
    // run, and this section carries the ONLY check that names a stopped prune
    // (prune_cron_scheduled, below). On 2026-12-17 the prune auto-paused, the
    // nightly reconciler unscheduled it, and this branch warned instead of
    // failing — so the ✗ line that was watching for exactly that never
    // printed, for a whole day, while content_revisions grew unbounded. The
    // cause was a 57014 statement timeout inside the gauge itself: it counts
    // over a table whose size is what the prune exists to bound, so the worse
    // the problem got, the less able the gauge was to report it.
    if (res.status === 404) {
      console.warn('⚠ content_revision_signals → HTTP 404 (migration 50010101100200 not applied yet)')
      console.warn('  This check measured NOTHING — it did not pass.')
    } else {
      console.error(`✗ content_revision_signals → HTTP ${res.status} — the gauge could not run`)
      console.error('  This check measured NOTHING. It is the only check that reports a stopped')
      console.error('  content_revision_prune, so a warning here reads as a healthy retention trail.')
      FAILED = true
    }
  } else {
    const cr = (await res.json()) ?? {}

    // A broken probe is not a clean trail. Absent keys must say so rather than
    // coercing to a reassuring zero.
    if (cr.triggers_attached === null || cr.triggers_attached === undefined) {
      console.error('✗ content_revision_signals returned no triggers_attached — the probe is broken')
      FAILED = true
    } else {
      const enabled = Number(cr.enabled ?? 0)
      const attached = Number(cr.triggers_attached ?? 0)
      const orphaned = cr.enabled_without_trigger ?? []
      const pgDisabled = cr.trigger_disabled_in_pg ?? []
      const rev24 = Number(cr.revisions_24h ?? 0)

      // The hard fail: the registry says this table is versioned and no trigger
      // is attached, so every write to it is going unrecorded right now.
      if (orphaned.length > 0) {
        console.error(`✗ ${orphaned.length} table(s) enabled for versioning with NO trigger attached: ${orphaned.join(', ')}`)
        console.error('  Writes to these are going unrecorded. Either attach the trigger or set')
        console.error('  content_versioned_tables.enabled = false — an enabled row with no trigger is a lie.')
        FAILED = true
      }

      // ALTER TABLE ... DISABLE TRIGGER is the emergency stop. It is not the
      // documented kill switch (that is the `enabled` column, which takes no
      // lock), so finding one disabled in pg means someone reached past it.
      if (pgDisabled.length > 0) {
        console.error(`✗ revision trigger disabled in Postgres on: ${pgDisabled.join(', ')}`)
        console.error('  The kill switch is content_versioned_tables.enabled, which needs no table lock.')
        console.error('  A trigger disabled via ALTER TABLE is invisible to the registry.')
        FAILED = true
      }

      // A generated column added AFTER the table was registered. It is derived,
      // so it will appear in every delta and can never be reverted.
      const genLoose = Number(cr.generated_not_ignored ?? 0)
      if (genLoose > 0) {
        console.error(`✗ ${genLoose} generated/identity column(s) are not in any ignore_columns list`)
        console.error('  They are derived, so they bloat every delta and no revert can write them back.')
        console.error('  Append them to content_versioned_tables.ignore_columns for that table.')
        FAILED = true
      }

      // Retention. If the prune cron stops, the disk argument this design rests
      // on (delta + a horizon on machine revisions) stops holding.
      if (attached > 0 && cr.prune_cron_scheduled === false) {
        console.error('✗ content_revision_prune is not scheduled while the trail is live')
        console.error('  Machine revisions accumulate with no horizon (~40.7k/day re-measured 2026-12-18,')
        console.error('  grouped by source_table; the earlier ~250k/day predates two ignore_columns rounds).')
        FAILED = true
      }
      const oldestSystem = Number(cr.oldest_system_days ?? 0)
      if (oldestSystem > 35) {
        console.warn(`⚠ Oldest machine revision is ${oldestSystem}d old (horizon is 21d) — prune is behind`)
      }

      // Volume is DESCRIBED, never failed on. A quiet day is legitimate; the
      // attachment checks above are what catch a dead trail.
      const kinds = Object.entries(cr.by_kind_24h ?? {})
        .map(([k, v]) => `${k} ${v}`)
        .join(', ')
      const mb = (Number(cr.bytes ?? 0) / 1048576).toFixed(1)
      console.log(
        `✓ Content revisions: ${attached}/${enabled} trigger(s) attached, ` +
          `${rev24} revision(s) in 24h${kinds ? ` (${kinds})` : ''}, ${mb} MB`,
      )
      if (attached === 0) {
        console.log('  No table is versioned yet — the zeroes above are absence, not health.')
      }
    }
  }
}

// ---------------------------------------------------------------------------
// §  The unified triage inbox actually loads
// ---------------------------------------------------------------------------
//
// get_unified_triage_queue() UNION ALLs `SELECT *` over every ACTIVE
// triage_sources view (17 of them). That makes the inbox an ALL-OR-NOTHING
// surface: one view whose column types, count or order disagrees with the rest
// is a PLAN-time failure, and the admin sees a dead page rather than a missing
// queue.
//
// That is not theoretical. triage_src_editorial emitted the raw enum types of
// editorial_drafts (editorial_entity_type, editorial_draft_status) where the
// other sixteen views emit text, and `UNION types text and
// editorial_entity_type cannot be matched` was the entire inbox from
// 20260801050000 until it was found by hand. Two properties made it survive:
//
//   * THE OFFENDING VIEW WAS EMPTY (0 pending editorial_drafts). A plan-time
//     failure does not care, so a view with nothing in it hid 7,525 real items.
//     No queue-depth, row-count or freshness check can see this.
//   * IT ONLY FAILS UNFILTERED. The RPC narrows the union to the requested
//     queue types, so every ?queue=<one> deep link kept working.
//
// So the probe has to be the union itself. triage_queue_signals() builds it
// from triage_sources exactly as the RPC does — it cannot measure a different
// set than the inbox serves — and RUNS it, which also catches a dropped column,
// a reordered SELECT list and a registered view that no longer exists.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/triage_queue_signals`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}',
  })
  if (!res.ok) {
    // A failed probe must SAY it failed rather than fall through to a default —
    // the same shape as the `last_error` 42703 that hid an open circuit breaker.
    console.warn(`⚠ triage_queue_signals → HTTP ${res.status} (20260914084603 not applied?) — this check measured NOTHING`)
  } else {
    const tq = await res.json()
    let sectionOk = true

    // `probe_ok` absent means an older function shape, not a healthy inbox.
    if (typeof tq?.probe_ok !== 'boolean') {
      console.error('✗ triage_queue_signals returned no `probe_ok` — the probe is broken, not the inbox healthy')
      FAILED = true; sectionOk = false
    } else if (tq.probe_ok !== true) {
      console.error(`✗ The unified triage inbox does not load: ${tq.union_error ?? 'no error reported'}`)
      console.error('  /admin/inbox is dead for every queue, not just the offending one.')
      const drift = Array.isArray(tq.type_drift) ? tq.type_drift : []
      for (const d of drift) {
        console.error(`  ${d.view}.${d.column} is ${d.type}; its sibling views use ${d.siblings_use}`)
      }
      if (drift.length === 0) {
        console.error('  No column-type drift — check for a view with a different column count or order.')
      }
      FAILED = true; sectionOk = false
    }

    // A registered view that no longer exists fails `SELECT * FROM public.<gone>`
    // at parse time, i.e. the same inbox-wide outage by a different route.
    const missing = Array.isArray(tq?.views_missing) ? tq.views_missing : []
    if (missing.length > 0) {
      console.error(`✗ triage_sources registers view(s) that do not exist: ${missing.join(', ')}`)
      console.error('  Deactivate the registry row or restore the view — the union names it either way.')
      FAILED = true; sectionOk = false
    }

    // Type drift with a passing probe is still a bug worth naming: the types
    // happen to unify today (text vs varchar) and the next one may not.
    const drift = Array.isArray(tq?.type_drift) ? tq.type_drift : []
    if (tq?.probe_ok === true && drift.length > 0) {
      console.warn(`⚠ ${drift.length} triage source column(s) disagree with their siblings but still unify:`)
      for (const d of drift) console.warn(`  ${d.view}.${d.column} is ${d.type}, siblings use ${d.siblings_use}`)
    }

    // Zero active sources makes every assertion above vacuous — the union would
    // be NULL and the RPC returns an empty page rather than raising.
    const active = Number(tq?.views_active ?? 0)
    if (active === 0) {
      console.error('✗ No ACTIVE triage_sources rows — the inbox is empty by configuration, and this check measured nothing')
      FAILED = true; sectionOk = false
    }

    if (sectionOk) {
      // Depth is DESCRIBED, never failed on: a drained inbox is the goal.
      console.log(`✓ Triage inbox loads: ${tq.rows ?? 0} item(s) across ${active} source view(s)`)
    }
  }
}

// 16. The review queue — the RATE, not the depth (2026-09-14).
//
//     `entity_review_queue` reached 3,997 open rows behind five human decisions
//     in sixty days and NOTHING said so. pipeline_hygiene_stats watches
//     staging, not review; get_admin_counts reports the depth as a number on a
//     card, where a queue being worked and a queue being abandoned are the same
//     rising figure; and every producer's automation row was green, because
//     filling the queue IS their job.
//
//     So depth is DESCRIBED and never failed on — a deep queue is a corpus
//     fact a human decides about. What hard-fails is what the automation in
//     50200101100100 guarantees: the closer is registered, is not
//     auto-paused-then-recovered, and is holding unactionable rows near zero.
//     A broken mechanism is an error; an awkward corpus is a warning, because a
//     check that fires on every run is one people learn to scroll past.
//
//     STANDALONE, like content_revision_signals/venue_dup_signals and for the
//     same reason: pipeline_hygiene_stats is a long CREATE OR REPLACE and a new
//     key there means restating every other one by hand — a merge-collision
//     surface.
//
//     A MISSING RPC HARD-FAILS HERE, unlike the 404 carve-out in §11b. The
//     function catches its own exceptions and answers probe_ok=false, so the
//     only ways a non-2xx reaches this branch are an unapplied migration or a
//     revoked grant — and an unreadable queue must never read as an empty one.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/review_queue_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 200)
    console.error(`✗ review_queue_signals → HTTP ${res.status} (migration 50200101100300 not applied? PGRST202 = the function does not exist) ${detail}`)
    console.error('  The review queue could not be read at all. Absence of a check is not absence of a backlog.')
    FAILED = true
  } else {
    const rq = (await res.json()) ?? {}
    if (rq.probe_ok !== true) {
      console.error(`✗ review_queue_signals did not report probe_ok — the probe is broken${rq.error ? `: ${rq.error}` : ''}`)
      FAILED = true
    } else {
      // An ABSENT key and a ZERO count must not look alike — the
      // accessibility_contradictions rule. Every threshold below coerces with
      // `?? 0`, so a renamed or dropped key would arrive as `undefined` and
      // report a clean queue having measured nothing.
      const REQUIRED = [
        'open_total',
        'open_by_cohort',
        'human_decisions_30d',
        'machine_decisions_30d',
        'last_human_decision_at',
        'open_age_days_median',
        'risk_blocked_open',
        'unactionable_open',
        'unregistered_field_open',
        'closer',
      ]
      const missing = REQUIRED.filter((k) => rq?.[k] === undefined)
      if (missing.length) {
        console.error(`✗ review_queue_signals is missing ${missing.join(', ')} — the gate cannot report what it does not return, so this is a broken probe, not a clean queue`)
        FAILED = true
      } else {
        const openTotal = Number(rq.open_total ?? 0)
        const humans = Number(rq.human_decisions_30d ?? 0)
        const machines = Number(rq.machine_decisions_30d ?? 0)
        const medianAge = Number(rq.open_age_days_median ?? 0)
        const riskBlocked = Number(rq.risk_blocked_open ?? 0)
        const unactionable = Number(rq.unactionable_open ?? 0)
        const unregistered = Number(rq.unregistered_field_open ?? 0)
        const closer = rq.closer ?? {}

        // The closer's own health. Auto-paused-then-recovered is the one-way
        // door of §6b: the pause deletes its own evidence, so from the row
        // alone a transient blip and a deliberate retirement read identically.
        // The probe computes that shape; this just reports it.
        if (closer.registered === undefined) {
          console.error('✗ review_queue_signals returned a closer with no `registered` key — the probe is broken')
          FAILED = true
        } else if (closer.registered === false) {
          console.error('✗ review_queue_close_unactionable has no admin_automations row — the closer is unregistered')
          console.error('  Nothing drains the unactionable rows, and pg_cron cannot be reconciled from a registry that does not describe it.')
          console.error('  Re-apply migration 50200101100100, which is the only scheduler for this job.')
          FAILED = true
        } else if (closer.falsely_paused === true) {
          console.error(`✗ review_queue_close_unactionable was auto-paused, then RECOVERED, and never re-enabled (last run ${closer.last_run_at ?? 'never'})`)
          console.error('  Its last recorded run SUCCEEDED — the pause was a transient blip, not a decision.')
          console.error('  Restore: UPDATE admin_automations SET enabled=true WHERE slug=\'review_queue_close_unactionable\';')
          FAILED = true
        }

        // Un-approvable no matter who looks: approve_entity_review raises
        // 'unsupported review field' when no active registry row describes the
        // field, so these rows can only ever be rejected. One is a producer
        // queueing a field nobody registered — a bug, not a backlog.
        if (unregistered > 0) {
          console.error(`✗ ${unregistered} open review row(s) name a field with no active review_field_registry entry`)
          console.error('  approve_entity_review raises `unsupported review field` on these — no reviewer can apply them.')
          console.error('  Register the field, or close the rows; a queue that collects undecidable work is how decisions get discarded.')
          FAILED = true
        }

        // The closer runs nightly at 06:35 and caps at 500 rows. A steady state
        // above that allowance means it is not running, or its predicate stopped
        // matching the rows it was written for.
        if (unactionable > 600) {
          console.error(`✗ ${unactionable} open review row(s) sit on entities with no readers (merged/ghost/closed/archived) — the closer caps at 500/night`)
          console.error('  Above that allowance it is not running or its predicate no longer matches.')
          console.error('  Check: SELECT public.run_review_queue_close_unactionable(500);')
          FAILED = true
        }

        // WARNINGS — the corpus, where a human decides what is acceptable.
        //
        // Zero human decisions is the headline and is deliberately NOT an
        // error: a genuinely quiet fortnight is legitimate. It is paired with
        // the depth so the two are read together — zero decisions against 40
        // open rows is a quiet week, zero against 3,997 is an abandoned queue.
        if (humans === 0 && openTotal > 500) {
          console.warn(`⚠ ${openTotal} open review row(s) and ZERO human decisions in 30 days (last human decision: ${rq.last_human_decision_at ?? 'never'})`)
          console.warn('  Machine decisions in the same window: ' + machines + '. A decision count is not evidence of human review — reviewer_id is.')
        }
        if (medianAge > 60) {
          console.warn(`⚠ Median open review row is ${medianAge}d old — the queue is rotting, not merely deep`)
        }
        // Advisory. These rows raise 42501 from approve_entity_review unless the
        // caller passes p_confirm, so they are the one number that measures a
        // reviewer's ability to finish the work at all. The invariant that the
        // UI sends the flag is asserted in the frontend tests, which is where it
        // can be observed; here it is context.
        if (riskBlocked > 0) {
          console.warn(`⚠ ${riskBlocked} open review row(s) are risk-gated — approving them needs the confirm flag`)
        }

        console.log(
          `✓ Review queue: ${openTotal} open (median ${medianAge}d), ` +
            `${humans} human / ${machines} machine decision(s) in 30d, ` +
            `${riskBlocked} risk-gated, ${unactionable} unactionable`,
        )
        // The cohorts are printed rather than warned on. A ⚠ that fires on every
        // run is noise; the shape of the backlog is what a reader needs to act,
        // and "which fields" is the first question a depth number provokes.
        const cohorts = Object.entries(rq.open_by_cohort ?? {})
          .sort((a, b) => Number(b[1]) - Number(a[1]))
          .slice(0, 3)
          .map(([k, v]) => `${k} ${v}`)
          .join(', ')
        if (cohorts) console.log(`  largest cohorts: ${cohorts}`)
        if (openTotal === 0) {
          console.log('  The queue is empty — the zeroes above are absence, not a worked queue.')
        }
      }
    }
  }
}

// § Glossary entries: conformance to the structural standard
//
//     The standard itself lives in styleguide_rules (99700101100000) — the
//     three-field contract, both legal registers, and the rule that a truncated
//     definition is never closed with a full stop. This is the number that says
//     whether the corpus still obeys it.
//
//     TWO OF THE FOUR KEYS ARE ZERO-INVARIANTS AND TWO ARE NOT, and the split is
//     about whether a machine can fix the row:
//
//       whitespace_dirty / stamp_as_definition — deterministically repairable
//       (99700101100200 drove both to 0), so any non-zero reading is a NEW
//       producer writing dirt, and that fails.
//
//       truncated_description — 23 rows sitting on a 500-char cap ending
//       mid-clause. Repairing them means regenerating lost text, so gating at the
//       baseline ships red on arrival and gets scrolled past (the cry-wolf shape
//       already removed once from the dedup backlog rule). GROWTH fails; the
//       standing 23 warn.
//
//       unresolved_disambiguation — 2 rows whose description is itself a "may
//       refer to:" list. CLAUDE.md already records bicon as unrepairable under
//       the rule, because the evidence column cannot be evidence for itself.
//       Advisory.
//
//       refers_to_lead — 199 descriptions that open by announcing the term
//       instead of stating the meaning ("Salirophilia refers to sexual arousal
//       from..."). Governed by styleguide rule tag-lead-states-the-meaning-not-
//       the-term. Repairing one means rewriting prose by hand, so GROWTH fails
//       and the standing backlog warns — same shape as truncated_description.
//       The anchor lives in SQL on purpose: hand measurements of this cohort
//       ranged 133-199 depending on how the lead was matched, and that spread
//       was a property of the regex rather than of the corpus.
//
//       commonwealth_in_own_voice — 4 rows. DELIBERATELY NOT a count of British
//       spellings in the corpus, which is 44 and would be actively harmful to
//       gate on: 39 of those sit in imported Wikipedia prose ("Norway, officially
//       the Kingdom of Norway..." carrying `kilometres`), whose real defect is
//       the imported lead, and Americanizing the spelling there polishes the
//       wrong thing. Scoped to descriptions under 200 chars, where our own
//       authored voice lives — measured at 0.15% against 3.9% above the bound.
//       `grey`, `labour` and `haemo`+philus are excluded so the gate can never
//       push someone to respell greysexual (a community's own name for itself),
//       the International Labour Organization, or a Latin binomial.
//       Ceiling is the exact baseline: the NEXT one fails, which is the point —
//       two of the four were authored hours after the last sweep cleaned them.
//
//     rows_scanned IS CHECKED FIRST AND SEPARATELY. An empty scan, a revoked
//     grant and a clean corpus all return the same reassuring zeros, and this
//     corpus is none of them.
//
//     A MISSING RPC HARD-FAILS. The function catches its own exceptions and
//     answers probe_ok=false, so a non-2xx means an unapplied migration or a
//     revoked grant — an unreadable corpus must never read as a clean one.
const TRUNCATED_DESCRIPTION_CEILING = 30
const REFERS_TO_LEAD_CEILING = 205
const COMMONWEALTH_OWN_VOICE_CEILING = 4
{
  const res = await fetch(`${BASE}/rest/v1/rpc/tag_prose_standard_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  // A 404 is "the migration has not landed yet" — legitimate while db push is in
  // flight, and unavoidable on the PR that introduces both: this job builds the
  // BRANCH but calls the LIVE backend, so a hard fail here could only go green
  // after the merge it blocks. That is a deadlock, not a guard (CLAUDE.md records
  // the same trap on `Critical paths`). Anything else IS a broken probe — a 500
  // from a bad plan, a revoked grant, a statement timeout on the full scan — and
  // collapsing both into a warning fails open exactly where the gate is needed.
  if (res.status === 404) {
    console.warn('⚠ tag_prose_standard_signals → HTTP 404 — glossary standard sentinel NOT DEPLOYED (migration 99700101100100). This is absence of a check, not absence of defects.')
  } else if (!res.ok) {
    const detail = (await res.text()).slice(0, 200)
    console.error(`✗ tag_prose_standard_signals → HTTP ${res.status} — the gate could not run. Absence of a check is not absence of defects; failing rather than warning so a broken probe cannot read as a clean corpus. ${detail}`)
    FAILED = true
  } else {
    const ts = (await res.json()) ?? {}
    if (ts.probe_ok !== true) {
      console.error(`✗ tag_prose_standard_signals did not report probe_ok — the probe is broken${ts.error ? `: ${ts.error}` : ''}`)
      FAILED = true
    } else if (Number(ts.rows_scanned ?? 0) < 1000) {
      console.error(`✗ tag_prose_standard_signals scanned only ${ts.rows_scanned ?? 0} descriptions — the probe is measuring nothing, not passing`)
      FAILED = true
    } else {
      for (const key of ['truncated_description', 'stamp_as_definition', 'unresolved_disambiguation', 'surname_stub', 'whitespace_dirty', 'refers_to_lead', 'commonwealth_in_own_voice']) {
        if (!(key in ts)) {
          console.error(`✗ tag_prose_standard_signals has no '${key}' key — that check measured NOTHING`)
          FAILED = true
        }
      }
      const ws = Number(ts.whitespace_dirty ?? 0)
      const stamp = Number(ts.stamp_as_definition ?? 0)
      const trunc = Number(ts.truncated_description ?? 0)
      const disamb = Number(ts.unresolved_disambiguation ?? 0)
      const surname = Number(ts.surname_stub ?? 0)
      const refersTo = Number(ts.refers_to_lead ?? 0)
      const britSpelling = Number(ts.commonwealth_in_own_voice ?? 0)

      if (ws > 0) {
        console.error(`✗ ${ws} active glossary description(s) carry stray whitespace — a zero-invariant since 99700101100200`)
        FAILED = true
      }
      if (stamp > 0) {
        console.error(`✗ ${stamp} active glossary description(s) publish a scrape timestamp as a definition`)
        console.error('  A stamp reads as content and defeats both indexable_without_description and the thin-page deindexer. NULL it; never invent a definition.')
        FAILED = true
      }
      if (trunc > TRUNCATED_DESCRIPTION_CEILING) {
        console.error(`✗ ${trunc} glossary descriptions are truncated at a length cap, above the ${TRUNCATED_DESCRIPTION_CEILING} ceiling`)
        console.error('  Growth means a producer is still writing into a cap. Do NOT "fix" these by appending a full stop — that hides the loss (styleguide rule tag-never-punctuate-a-truncation).')
        FAILED = true
      } else if (trunc > 0) {
        console.warn(`⚠ ${trunc} glossary descriptions are truncated at a length cap (ending mid-clause)`)
        console.warn('  Repairable only by regenerating the lost text. Never close one with a full stop.')
      }
      if (disamb > 0) {
        console.warn(`⚠ ${disamb} glossary description(s) are themselves a "may refer to:" disambiguation list`)
        console.warn('  Unrepairable under the evidence rule — the description cannot be evidence for itself. Needs a human sense decision.')
      }
      // A ZERO-INVARIANT, unlike the warning above, and the difference is whether
      // the row can be repaired at all. A "may refer to:" list cannot be — the
      // description would have to be evidence for itself. A surname stub can:
      // null it and let the thin-page gate deindex the row, which is what
      // 99960101100100 did to the eight that were live and uncounted when this
      // arm was added. So it gates at zero rather than warning, and was not red
      // on arrival.
      if (surname > 0) {
        console.error(`✗ ${surname} active glossary description(s) are an English Wikipedia surname stub ("X is a surname. Notable people with the surname include:")`)
        console.error('  A name-only Wikipedia lookup answered with a surname page — the namesake chimera _shared/tag-wiki-guard.ts seals at the producer, which does nothing for prose already written.')
        console.error('  NULL the description and let trg_tag_thin_page_gate deindex the row as thin. Never write a definition to fill the hole: minting vocabulary is the guess this class came from.')
        FAILED = true
      }
      if (refersTo > REFERS_TO_LEAD_CEILING) {
        console.error(`✗ ${refersTo} glossary descriptions open by announcing the term rather than stating the meaning, above the ${REFERS_TO_LEAD_CEILING} ceiling`)
        console.error('  Growth means new entries are still being written in this register (styleguide rule tag-lead-states-the-meaning-not-the-term).')
        console.error('  Fix by rewriting the lead to start at the meaning — the term is already the heading. Never by deleting the description.')
        FAILED = true
      } else if (refersTo > 0) {
        console.warn(`⚠ ${refersTo} glossary descriptions open by announcing the term ("X refers to...", "X is a slang term for...")`)
        console.warn('  A hand-rewrite backlog, not a machine fix. Worked down in batches; this gate only stops it growing.')
      }
      if (britSpelling > COMMONWEALTH_OWN_VOICE_CEILING) {
        console.error(`✗ ${britSpelling} short glossary descriptions carry a Commonwealth spelling in our own authored voice, above the ${COMMONWEALTH_OWN_VOICE_CEILING} ceiling`)
        console.error('  styleguide rule spelling-and-units: follow the source material, otherwise American.')
        console.error('  Do NOT widen this into a corpus-wide respelling. Imported encyclopedic prose is excluded on purpose, and greysexual / International Labour Organization / Haemophilus are never "fixed".')
        FAILED = true
      } else if (britSpelling > 0) {
        console.warn(`⚠ ${britSpelling} short glossary description(s) carry a Commonwealth spelling in our own voice`)
      }
      if (ws === 0 && stamp === 0 && trunc === 0 && disamb === 0 && surname === 0 && refersTo === 0 && britSpelling === 0) {
        console.log('✓ glossary descriptions conform to the structural standard')
      }
    }
  }
}

// § Clinical codes left behind by a disowned Wikidata entity
//
//     The same failure as the prose section below, in a worse artifact. A tag
//     whose wrong `wikidata_id` is cleared leaves run_tag_medical_codes_sync's
//     work set (`status='active' AND wikidata_id ~ '^Q[0-9]+$'`), so the sync can
//     never refresh OR retract its codes again — the documented remedy is what
//     freezes them. That left ICPC-2 A96 ("death") rendering on /tags/passing and
//     ICD-10 U07.1 (COVID-19) on /tags/seafood. 99980101100100 reaps them after
//     every sync; this asserts the reaper is still wired and still winning.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/tag_medical_code_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  // 404 = the migration has not landed yet, which is unavoidable on the PR that
  // introduces both (this job builds the BRANCH and calls the LIVE backend, so a
  // hard fail could only go green after the merge it blocks — a deadlock, not a
  // guard). Every other non-ok status IS a broken probe and must fail.
  if (res.status === 404) {
    console.warn('⚠ tag_medical_code_signals → HTTP 404 — clinical-code sentinel NOT DEPLOYED (migration 99980101100100). This is absence of a check, not absence of defects.')
  } else if (!res.ok) {
    const detail = (await res.text()).slice(0, 200)
    console.error(`✗ tag_medical_code_signals → HTTP ${res.status} — the gate could not run. A broken probe must not read as a clean corpus. ${detail}`)
    FAILED = true
  } else {
    const mc = (await res.json()) ?? {}
    if (mc.probe_ok !== true) {
      console.error('✗ tag_medical_code_signals did not report probe_ok — the probe is broken')
      FAILED = true
    } else if (Number(mc.code_rows_total ?? 0) < 100) {
      // Coverage before verdict: zero orphans over an empty table is not clean.
      console.error(`✗ tag_medical_code_signals sees only ${mc.code_rows_total ?? 0} code rows — it is measuring nothing, not passing`)
      FAILED = true
    } else {
      const orphans = Number(mc.orphan_code_rows ?? 0)
      const orphanTags = Number(mc.orphan_tags ?? 0)
      if (!('orphan_code_rows' in mc)) {
        console.error("✗ tag_medical_code_signals has no 'orphan_code_rows' key — that check measured NOTHING")
        FAILED = true
      } else if (orphans > 0) {
        const named = Array.isArray(mc.orphan_examples) ? mc.orphan_examples.join(', ') : ''
        console.error(`✗ ${orphans} clinical code row(s) on ${orphanTags} tag(s) the sync can no longer refresh${named ? `: ${named}` : ''}`)
        console.error('  A code whose tag lost its Wikidata identifier can only ever be stale — it outlives the entity that produced it and renders to readers.')
        console.error('  Do NOT repoint the identifier to silence this: the sync rebuilds codes from it weekly, so a plausible-but-wrong QID regenerates wrong codes forever.')
        FAILED = true
      } else {
        console.log(`✓ no orphaned clinical codes (${mc.code_rows_total} rows over ${mc.tags_total} tags)`)
      }

      // Round eighteen: a band headed "Diagnostic codes" publishing a code for a
      // country, an occupation, a garment or a kinship relation. The verdict is
      // STORED in tag_entity_class_probe because this probe is pure SQL and
      // cannot fetch P31 itself — so coverage is read FIRST: zero refused rows
      // over an unprobed corpus is vacuous, not clean, and only unprobed_qids
      // tells the two apart.
      //
      // The key being ABSENT warns rather than fails, for the same reason the
      // 404 above does — the nightly run checks out main and calls the LIVE
      // backend, so in the window where main carries the newer script and prod
      // has not applied the migration a hard fail would be red for something
      // that is not a defect.
      if (!('nonclinical_code_rows' in mc)) {
        console.warn('⚠ tag_medical_code_signals has no \'nonclinical_code_rows\' key — the non-clinical gate is NOT DEPLOYED (migration 99991789851492). Absence of a check, not absence of defects.')
      } else {
        const nonclinical = Number(mc.nonclinical_code_rows ?? 0)
        const probeRows = Number(mc.probe_rows ?? 0)
        const unprobed = Number(mc.unprobed_qids ?? 0)
        if (probeRows === 0) {
          console.error('✗ tag_entity_class_probe is empty — the non-clinical invariant is measuring nothing, not passing')
          FAILED = true
        } else if (nonclinical > 0) {
          const named = Array.isArray(mc.nonclinical_examples) ? mc.nonclinical_examples.join(', ') : ''
          console.error(`✗ ${nonclinical} non-clinical code row(s) on ${mc.nonclinical_tags ?? 0} tag(s)${named ? `: ${named}` : ''}`)
          console.error('  SNOMED CT, ICD-11 and ICPC-2 carry whole axes for geography, occupations, kinship, objects and social circumstances. Those are real codes and not diagnoses.')
          console.error('  If the vocabulary in medical_code_entity_class_verdict() was just extended, call run_tag_medical_codes_reap_nonclinical() in the same migration rather than waiting for Monday.')
          FAILED = true
        } else if (unprobed > 0) {
          console.warn(`⚠ ${unprobed} code-bearing entit(ies) have no class probe yet — the non-clinical invariant does not cover them until the Monday sync runs`)
        } else {
          console.log(`✓ no non-clinical clinical codes (${probeRows} entities probed, ${mc.unknown_verdict_qids ?? 0} with a class the gate does not recognise — those are ALLOWED by design)`)
        }
      }
    }
  }
}

// § Prose left behind by a disowned Wikidata entity
//
//     The second half of the wrong-entity failure. tag_wikidata_repair_regressions()
//     above watches the IDENTIFIER coming back; nothing watched the TEXT the
//     identifier produced, which is how `suspension` kept serving a definition of
//     an administrative account ban for ten days after a human correctly diagnosed
//     it and nulled the QID, and how `spotter` kept the prose of a 2018 video game
//     after 20261008100000 disowned it.
//
//     RATCHET, NOT A ZERO-INVARIANT. The backlog can only be worked down by hand,
//     so the count WARNS and only GROWTH fails. Growth means a producer is writing
//     new prose from a disowned entity — a live regression rather than a backlog —
//     and that is worth stopping a build for. A rule that fired on every run from
//     the day it shipped would be scrolled past, which is the same reasoning that
//     put the dedup backlog rule on the median age rather than the oldest.
//
//     The ceiling is deliberately ABOVE the measured baseline. 364 rows on
//     2026-09-14; 50500101100000 repairs 26 by hand, 11 of which are in this
//     cohort, so the expected value on the next run is ~353. 380 leaves headroom
//     for concurrent glossary work without letting a real regression through.
//
//     A MISSING RPC HARD-FAILS. The function catches its own exceptions and
//     answers probe_ok=false, so a non-2xx here means an unapplied migration or a
//     revoked grant — and an unreadable corpus must never read as a clean one.
const DISOWNED_PROSE_CEILING = 380
{
  const res = await fetch(`${BASE}/rest/v1/rpc/tag_disowned_prose_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 200)
    console.error(`✗ tag_disowned_prose_signals → HTTP ${res.status} (migration 50500101100300 not applied? PGRST202 = the function does not exist) ${detail}`)
    FAILED = true
  } else {
    const dp = (await res.json()) ?? {}
    if (dp.probe_ok !== true) {
      console.error(`✗ tag_disowned_prose_signals did not report probe_ok — the probe is broken${dp.error ? `: ${dp.error}` : ''}`)
      FAILED = true
    } else if (Number(dp.audit_rows ?? 0) === 0) {
      // An empty audit table and a cleaned corpus both yield zero surviving
      // rows. Distinguishing them is the whole reason this key is reported.
      console.error('✗ tag_disowned_prose_signals: the repair audit is empty, so the zeroes below measure nothing')
      FAILED = true
    } else {
      const sd = Number(dp.sd_surviving ?? 0)
      const ld = Number(dp.ld_surviving ?? 0)
      const idx = Number(dp.indexable_surviving ?? 0)
      if (sd > DISOWNED_PROSE_CEILING) {
        console.error(`✗ tag_disowned_prose_signals: ${sd} rows still carry prose from a disowned entity, above the ${DISOWNED_PROSE_CEILING} ceiling`)
        console.error('  This number is supposed to fall. Growth means something is WRITING prose from an entity a repair already rejected.')
        FAILED = true
      } else if (sd > 0) {
        console.warn(`⚠ ${sd} active tags still carry the short_description a disowned Wikidata entity produced (${ld} long_description, ${idx} indexable)`)
        console.warn('  An upper bound, not a defect count — a hand-read sample of 24 was ~45% genuinely wrong. Worked down by hand.')
      } else {
        console.log('✓ no active tag carries prose from a disowned Wikidata entity')
      }
    }
  }
}

// ---------------------------------------------------------------------------
// §  Geographic dedup: never suggest merging two differently-named places
// ---------------------------------------------------------------------------
//
//     Measured on 2026-09-14, `run_dedup_truth_sweep('city','dry_run')` returned
//     `{would_merge: 0, would_queue: 118}` and ALL 118 came from one arm,
//     `geo_only_2km`, which paired rows whose names DIFFER on distance alone. So
//     100% of the city engine's output was a proposal to merge two different
//     places: Ueberlingen <-> Wernigerode (Lake Constance vs the Harz) at "0 m",
//     Pirna <-> Baden-Baden at 265 m, Garden Grove California <-> Egham England
//     at 580 m. The metre readings are the placeholder-coordinate signature, not
//     proximity — a missing geocode falls back to a shared centroid.
//
//     ZERO-TOLERANCE, NO BASELINE, unlike the disowned-prose ratchet above. This
//     is not a backlog to work down: a single different-name pair sitting open is
//     one an admin can approve, and approving it destroys a real city. The engine
//     side is asserted too, because an empty queue proves nothing while an arm
//     that generates such pairs is still installed.
//
//     The qualifier form ("Berlin" vs "Berlin, Germany") is the SAME name
//     carrying a qualifier and is excluded — that is a legitimate duplicate and
//     the engine now merges it on the base row's Wikidata id.
//
//     A MISSING RPC HARD-FAILS: the function answers probe_ok=false on its own
//     failures, so a non-2xx means an unapplied migration or a revoked grant, and
//     an unreadable engine must never read as a clean one.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/geo_dedup_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 200)
    console.error(`✗ geo_dedup_signals → HTTP ${res.status} (migration 51000101100300 not applied? PGRST202 = the function does not exist) ${detail}`)
    FAILED = true
  } else {
    const g = (await res.json()) ?? {}
    if (g.probe_ok !== true) {
      console.error('✗ geo_dedup_signals did not report probe_ok — the dedup engine could not be dry-run, so the counts below measure nothing')
      FAILED = true
    } else {
      const diff = Number(g.open_diff_name_pairs ?? 0)
      if (diff > 0) {
        console.error(`✗ ${diff} open city dedup pairs name two DIFFERENT places (of ${g.open_city_pairs} open)`)
        console.error('  A geographic merge may only be proposed from an identical name key, a qualifier of it, or a shared Wikidata id.')
        FAILED = true
      }
      if (g.proximity_arm_retired !== true) {
        console.error('✗ the geo_only_2km proximity arm is installed again — it pairs differently-named places on distance alone')
        FAILED = true
      }
      if (g.real_source_arms !== true) {
        console.error('✗ the real-source geographic arms (qid_exact / name_qualifier / name_exact_iso) are not installed')
        FAILED = true
      }
      if (diff === 0 && g.proximity_arm_retired === true && g.real_source_arms === true) {
        console.log(`✓ geographic dedup is name- and gazetteer-based (${g.open_city_pairs} open pairs, 0 naming different places; city dry run would_merge=${g.city_would_merge} would_queue=${g.city_would_queue})`)
      }
    }
  }
}

// §18 — the news quality drain must be able to REACH its own queue.
//
//     The fault this exists for is not depth. `news_verdict_geo_backfill` (*/10)
//     posts enqueue+run and books a successful run either way; on 2026-09-14 it
//     had been doing that against an enqueue selector that returned ZERO rows
//     corpus-wide while 782 items showed in /admin/inbox and 346 of them had
//     never been judged at all. last_run_status said 'success' throughout.
//
//     So the gate is unjudged_unreachable: rows in review with no verdict that
//     the selector will not offer and that are not in flight. Depth
//     (judged_in_review) is a genuine human queue and NEVER gates.
//
//     A MISSING RPC HARD-FAILS. The function answers probe_ok=false on its own
//     failures, so a non-2xx means an unapplied migration or a revoked grant —
//     and a drain nobody can measure must never read as a healthy one.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/news_quality_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 200)
    console.error(`✗ news_quality_signals → HTTP ${res.status} (migration 61000301100100 not applied? PGRST202 = the function does not exist) ${detail}`)
    FAILED = true
  } else {
    const q = (await res.json()) ?? {}
    if (q.probe_ok !== true) {
      console.error(`✗ news_quality_signals did not report probe_ok — the drain could not be measured: ${q.error ?? '(no error given)'}`)
      FAILED = true
    } else {
      const unreachable = Number(q.unjudged_unreachable ?? 0)
      if (unreachable > 0) {
        console.error(`✗ ${unreachable} news articles sit in the review queue with NO verdict and cannot be re-judged`)
        console.error(`  (${q.unjudged_in_review} unjudged in review, ${q.eligible_now} eligible for the drain, attempt_epoch=${q.attempt_epoch ?? 'UNSET'})`)
        console.error('  A human is being asked to decide something no machine ever looked at. Either the cause of the')
        console.error('  failures was ours — move news_quality_settings.attempt_epoch and say why — or disposition the rows.')
        FAILED = true
      }
      if (Number(q.review_rows_in_search ?? 0) > 0) {
        console.error(`✗ ${q.review_rows_in_search} news rows awaiting quality review are live in search_documents`)
        FAILED = true
      }
      if (unreachable === 0) {
        const stale = Number(q.stale_image_block ?? 0)
        console.log(`✓ news quality drain is reachable (${q.unjudged_in_review} unjudged, ${q.eligible_now} eligible, ${q.judged_in_review} judged awaiting a human)`)
        if (stale > 0) {
          console.log(`  note: ${stale} rows are blocked on 'image_unusable' whose image_url is now NULL — a stated reason that outlived what it described`)
        }
      }
    }
  }
}

// §18b — news staging review queue holds only real decisions.
//
// 99991792729790 drained the machine-held part of the queue: empty verdicts are
// retried (3 attempts) and a verdict blocked only by an unusable image or
// pending entity links publishes. Both counts are zero by construction; a
// non-zero value means the staging relaxations or the retry were reverted.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/news_staging_review_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (res.status === 404) {
    console.warn('⚠ news_staging_review_signals not deployed yet (migration 99991792729790) — skipped')
  } else if (!res.ok) {
    console.error(`✗ news_staging_review_signals → HTTP ${res.status} ${(await res.text()).slice(0, 200)}`)
    FAILED = true
  } else {
    const q = (await res.json()) ?? {}
    if (q.probe_ok !== true) {
      console.error('✗ news_staging_review_signals did not report probe_ok')
      FAILED = true
    } else {
      const empty = Number(q.empty_held_under_cap ?? 0)
      const relax = Number(q.relaxable_held ?? 0)
      if (empty > 0) {
        console.error(`✗ ${empty} empty news verdicts are held for a human before their 3 retries`)
        FAILED = true
      }
      if (relax > 0) {
        console.error(`✗ ${relax} news rows are held only by image_unusable / entity_links_pending_review`)
        FAILED = true
      }
      if (Number(q.no_verdict_older_7d ?? 0) > 0) {
        console.warn(`⚠ ${q.no_verdict_older_7d} news staging rows older than 7 days still have no verdict (quality call too slow?)`)
      }
      if (empty === 0 && relax === 0) {
        console.log(`✓ news review queue holds decisions only (${q.held_total} held: ${q.judged_awaiting_human} judged, ${q.no_verdict} awaiting a verdict)`)
      }
    }
  }
}

// §19 — the item-level audit inspector must stay honest.
//
// The timeline is only as trustworthy as three things it cannot check about
// itself: that audit_entity_registry still agrees with the catalog, that the
// function is still DEFINER *with a role gate in its body*, and that anon holds
// no EXECUTE. The second matters most here because
// scripts/check-anon-function-grants.mjs is scoped to VOLATILE definers and is
// structurally blind to a STABLE one like entity_audit_timeline — a future
// CREATE OR REPLACE that drops the gate would ship silently.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/audit_inspector_signals`, {
    method: 'POST',
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: '{}',
  })

  if (res.status === 404) {
    // Same carve-out reasoning as §16: the nightly run checks out main and calls
    // the LIVE database, so in the window where main carries this script and
    // prod has not applied 99991790362392, a hard fail would be red for
    // something that is not a defect.
    console.warn(
      '⚠ audit_inspector_signals → HTTP 404 — audit-inspector sentinel NOT DEPLOYED (migration 99991790362392). This is absence of a check, not absence of defects.',
    )
  } else if (!res.ok) {
    console.error(
      `✗ audit_inspector_signals → HTTP ${res.status} — the gate could not run. A broken probe must not read as a clean corpus.`,
    )
    FAILED = true
  } else {
    const a = await res.json()

    if (!a || a.probe_ok !== true) {
      console.error(
        `✗ audit_inspector_signals did not report probe_ok — the probe is broken: ${a?.error ?? 'no error given'}`,
      )
      FAILED = true
    } else if (Number(a.registry_rows ?? 0) < 11) {
      // Zero drift over an empty registry is vacuous, not clean.
      console.error(
        `✗ audit_inspector_signals sees only ${a.registry_rows ?? 0} registry rows — it is measuring nothing, not passing`,
      )
      FAILED = true
    } else {
      const drift = a.catalog_drift ?? []
      const missingGaps = a.gap_keys_missing ?? []

      if (drift.length > 0) {
        console.error(
          `✗ audit_entity_registry disagrees with the catalog on ${drift.length}: ${drift.join(', ')}` +
            '\n  A row claiming a column the table does not have makes that type read as having no provenance at all.',
        )
        FAILED = true
      }
      if (missingGaps.length > 0) {
        console.error(
          `✗ ${missingGaps.length} coverage-gap key(s) have no written explanation: ${missingGaps.join(', ')}` +
            '\n  These are the sentences saying what the timeline CANNOT show. Unexplained, they render as raw codes.',
        )
        FAILED = true
      }
      if (a.timeline_exists !== true) {
        console.error(
          '✗ entity_audit_timeline does not exist while its registry does — the inspector would fail for every record',
        )
        FAILED = true
      }
      if (a.timeline_is_definer === true && a.timeline_has_role_gate !== true) {
        console.error(
          '✗ entity_audit_timeline is SECURITY DEFINER with no has_any_role_jwt gate in its body.' +
            '\n  check-anon-function-grants.mjs cannot see this — it only inspects VOLATILE definers.',
        )
        FAILED = true
      }
      for (const [key, what] of [
        ['anon_can_call_timeline', 'call entity_audit_timeline'],
        ['anon_can_read_registry', 'read audit_entity_registry'],
        ['anon_can_read_explanations', 'read pipeline_explanations'],
      ]) {
        if (a[key] === true) {
          console.error(`✗ anon can ${what} — the audit layer exposes raw ingest payloads and pipeline internals`)
          FAILED = true
        }
      }

      // Advisory and growth-gated rather than a zero-invariant: this can only be
      // driven down by a human writing prose, so a zero rule would ship red and
      // get scrolled past. The authoritative producer-side check is
      // scripts/check-explanation-keys.mjs, which runs at PR time.
      const unexplained = Number(a.unexplained_keys ?? 0)
      if (unexplained > 0) {
        console.warn(`⚠ ${unexplained} registered explanation(s) have an empty body`)
      }
      if (drift.length === 0 && missingGaps.length === 0) {
        console.log(
          `✓ audit inspector honest (${a.registry_rows} entity types, ${a.explanation_rows} explanations, no catalog drift, definer gated, anon revoked)`,
        )
      }
    }
  }
}

// §20 — the i18n dispatcher must be able to REACH the locales it dispatches.
//
//     `run_i18n_translation_dispatch` fires net.http_post and used to discard
//     the request id, so a target the edge function REJECTED looked exactly
//     like one it served: last_run_at advanced, the loop counted it, pg_cron
//     recorded `succeeded` — 5,562 times out of 5,562.
//
//     Measured 2026-09-19, that hid a total outage of four locales.
//     translate-i18n-batch still held the pipeline's FIRST allowlist
//     (de fr es it pt nl pl ru tr uk sv) while the dispatcher seeded the
//     frontend's (de fr es it pt ru zh ja ko ar). zh/ja/ko/ar 400'd on EVERY
//     fire — 60 of 150 targets, 40% of every slot — and coverage showed it:
//     12k-16k rows per European locale against 250-1,100 for the four.
//
//     A 4xx HARD-FAILS with no threshold. It is a contract bug (bad locale,
//     bad table, bad field) and can never be transient, so waiting for it to
//     happen three times only delays the same answer. 5xx and network errors
//     accumulate into `failing_targets` instead, and a pg_net timeout is
//     PARTIAL and never counted at all.
//
//     A MISSING RPC HARD-FAILS: a dispatcher nobody can measure must not read
//     as a healthy one — which is the entire defect this section exists for.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/i18n_dispatch_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 200)
    console.error(`✗ i18n_dispatch_signals → HTTP ${res.status} (migration 99991790380618 not applied? PGRST202 = the function does not exist) ${detail}`)
    FAILED = true
  } else {
    const q = (await res.json()) ?? {}
    if (q.probe_ok !== true) {
      console.error('✗ i18n_dispatch_signals did not report probe_ok — the dispatcher could not be measured')
      FAILED = true
    } else if (Number(q.targets_enabled ?? 0) === 0) {
      // Zero enabled targets returns zero of everything else too. An empty
      // registry and a healthy one must not give the same reassuring answer.
      console.error('✗ i18n_translation_targets has no enabled rows — the translation pipeline has no work list at all')
      FAILED = true
    } else {
      const clientErr = Number(q.client_error_targets ?? 0)
      const neverOk = Number(q.never_succeeded ?? 0)
      const failing = Number(q.failing_targets ?? 0)

      if (clientErr > 0) {
        console.error(`✗ ${clientErr} i18n translation targets are being REJECTED by translate-i18n-batch (4xx)`)
        for (const s of q.client_error_sample ?? []) {
          console.error(`    ${s.target} → HTTP ${s.status}: ${s.error}`)
        }
        console.error('  A 4xx here is a contract bug, not a blip: the dispatcher is sending something the')
        console.error('  function refuses. Check _shared/locales.ts against the i18n_translation_targets seed.')
        FAILED = true
      }
      // never_succeeded WARNS; it does not gate. It was a hard fail for the
      // first hours after the sentinel shipped, and prod immediately showed
      // why that is wrong: within three hours it fired on ONE target
      // (unified_tags.name/zh) whose failure was `502 LLM returned non-JSON
      // output` — a flake, not a contract. Measured at the same moment: 150
      // of 150 targets resolved and 149 had succeeded, so the path plainly
      // worked. Gating on it would have painted the board red for an LLM
      // having a bad afternoon, which is how a check gets scrolled past.
      //
      // Nothing is lost by the downgrade, and that was checked rather than
      // assumed: the incident this section exists for was 60 targets at HTTP
      // 400, and `client_error_targets` above hard-fails on a single 4xx with
      // no threshold. A contract break is still caught on the first fire.
      if (neverOk > 0) {
        console.warn(`⚠ ${neverOk} i18n targets have been answered and have never succeeded (5xx/parse — see consecutive_failures)`)
      }
      if (failing > 0) {
        console.warn(`⚠ ${failing} i18n targets have 3+ consecutive failures (5xx/network — transient until it isn't)`)
      }
      if (clientErr === 0) {
        const locales = Array.isArray(q.locales) ? q.locales.join(',') : '?'
        console.log(`✓ i18n dispatch reaching all targets (${q.targets_enabled} enabled, locales ${locales}, ${q.unresolved} in flight)`)
      }
    }
  }
}

// §23 — an article the quality gate PASSED must be reachable by a crawler.
//
// The cohort size is reported first because zero deindexed rows over an empty
// cohort is vacuous. Trigger attachment is checked separately so a missing
// seal cannot look like a repaired corpus. Deliberate human de-indexes are
// identified from content_revisions and excluded.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/news_index_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 200)
    console.error(`✗ news_index_signals → HTTP ${res.status} (migration 99991790880121 not applied? PGRST202 = the function does not exist) ${detail}`)
    FAILED = true
  } else {
    const q = (await res.json()) ?? {}
    if (q.probe_ok !== true) {
      console.error('✗ news_index_signals did not report probe_ok — news indexability could not be measured')
      FAILED = true
    } else if (q.trigger_attached !== true) {
      console.error('✗ trg_news_enforce_seo_indexable is missing or disabled — rejected/review articles can go indexable')
      FAILED = true
    } else if (Number(q.passed_unblocked_total ?? 0) < 1000) {
      console.error(`✗ news_index_signals is measuring nothing: only ${q.passed_unblocked_total} passed/unblocked articles`)
      FAILED = true
    } else {
      const stranded = Number(q.deindexed_despite_publish_verdict ?? 0)
      if (stranded > 0) {
        console.error(`✗ ${stranded} news articles the gate PASSED with no blockers are deindexed against their own shouldPublish verdict`)
        console.error(`  (${q.passed_unblocked_indexable} of ${q.passed_unblocked_total} passed/unblocked articles are indexable; ${q.human_deindexed_excluded} excluded as deliberate human de-indexes)`)
        console.error('  The one-way door is back: something de-indexed them and nothing writes seo_indexable=true.')
        FAILED = true
      } else {
        console.log(`✓ news indexability intact (${q.passed_unblocked_indexable}/${q.passed_unblocked_total} passed+unblocked are indexable, ${q.human_deindexed_excluded} human de-indexes respected)`)
      }
    }
  }
}

// §24 — phone numbers are stored in ONE format: E.164 (+<calling code><number>).
// phone_canonical_guard() rewrites every write on venues / organizations /
// hotels, so a non-E.164 value means a writer bypassed it (or the trigger is
// gone). The guard being ATTACHED is checked separately from the count,
// because an absent trigger and a clean table both read zero.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/phone_format_signals`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}',
  })
  if (res.status === 404) {
    console.warn('⚠ phone_format_signals → 404 (99991790877996 not applied yet?) — this check measured NOTHING')
  } else if (!res.ok) {
    console.error(`✗ phone_format_signals → HTTP ${res.status} — the phone-format probe is broken`)
    FAILED = true
  } else {
    const sig = await res.json()
    let sectionOk = true
    if (sig?.probe_ok !== true || !(Number(sig?.rules) > 0)) {
      console.error('✗ phone_format_signals did not report probe_ok / phone_country_rules is empty')
      FAILED = true; sectionOk = false
    }
    for (const [table, t] of Object.entries(sig?.tables ?? {})) {
      if (t?.trigger_attached !== true) {
        console.error(`✗ ${table}: phone_canonical_guard is NOT attached — phone writes are unformatted`)
        FAILED = true; sectionOk = false
      }
      const bad = Number(t?.non_e164 ?? 0)
      if (bad > 0) {
        console.error(`✗ ${table}: ${bad} phone values are not E.164 — a writer bypassed the guard,`)
        console.error(`  or the backfill has not run: scripts/data-quality/backfill-phone-canonical.mjs`)
        FAILED = true; sectionOk = false
      }
    }
    if (sectionOk) {
      const v = sig.tables?.venues ?? {}
      console.log(`✓ phone numbers are E.164 (venues ${v.with_phone}, ${v.rejected} unconvertible kept in enrichment_status.phone_rejected)`)
    }
  }
}

// The single exit. Reached whether or not anything failed, so the ✗ lines above
// are the complete list rather than "the first one we tripped over".
// §22 — an event↔venue link is validated ONCE, at link time, and never re-checked.
//
// `link_event_venues` is not the problem and was measured before this was written: its
// auto branch is `name_exact AND (distance_m IS NULL OR distance_m < 500)` -- five
// hundred METRES -- and across all 132 links it has ever recorded the worst distance is
// 430.0 m. What it cannot do is notice that a link it made correctly has since drifted,
// because either side may acquire or correct its coordinates afterwards. Two links sat
// at 2,398 km and 10,381 km for over a year on that blind spot (99991790537156), and
// they were found by hand.
//
// 100 km is measured, not chosen: p99 is 10.2 km and the largest legitimate value is
// 14.0 km (a Berlin event on its city centroid with its venue out at Marina Base), so
// the bound carries ~7x headroom while catching both offenders by orders of magnitude.
//
// links_total and links_checkable are read BEFORE the count, because "zero links over
// 100 km" is equally true of an empty corpus, a corpus with no coordinates at all, and
// a clean one.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/event_venue_link_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!res.ok) {
    console.warn(
      `⚠ event_venue_link_signals → HTTP ${res.status} (RPC missing? migration 99991790537156)`,
    )
    console.warn('  This check measured NOTHING — it did not pass.')
  } else {
    const s = (await res.json()) ?? {}
    // A probe that cannot look must never read as "looked and found none".
    if (s.probe_ok !== true) {
      console.error('✗ event_venue_link_signals returned no probe_ok — the probe is broken')
      FAILED = true
    } else if (Number(s.links_checkable ?? 0) < 1000) {
      console.error(
        `✗ only ${s.links_checkable} event↔venue link(s) carry coordinates on both sides ` +
          `(of ${s.links_total} links) — the distance check below is measuring almost nothing`,
      )
      FAILED = true
    } else {
      const over = Number(s.over_100km ?? 0)
      if (over > 0) {
        console.error(`✗ ${over} event(s) are attached to a venue over 100 km away:`)
        for (const o of s.offenders ?? []) {
          console.error(`    ${o.title} → ${o.venue} (${o.km} km)`)
        }
        console.error('  → A venue name that exists in several cities was matched in the wrong one,')
        console.error('    or a link made correctly has drifted since. Relink only onto a venue the')
        console.error("    event's OWN coordinates corroborate; otherwise detach and flag.")
        console.error('  → Do NOT reach for link_event_venues: its gate is 500 m and is holding.')
        FAILED = true
      } else {
        console.log(
          `✓ event↔venue links: ${s.links_checkable}/${s.links_total} checkable, ` +
            `p99 ${s.p99_km} km, none over 100 km`,
        )
      }
    }
  }
}

// 19. Derived event geography that outlived its input (2026-09-30).
//
// `run_event_geo_fill` visited a row once, ever — its selector was
// `p_force or not (enrichment_status ? 'event_geo_fill')` — so a row whose gap re-opened
// was never refilled. 99991790719660 added a fillable-gap arm, and this watches the two
// quantities that arm is about.
//
// `stale_centroid_far` is a ZERO-INVARIANT and the reason the section exists: an event
// carrying the centroid of a merged-away city that is a DIFFERENT place from the city it
// is now presented on. `merge_cities` writes `events.city` text and does NOT re-derive
// coordinates, so a merge of two far-apart rows leaves the loser's coordinates behind.
// That producer is deliberately unchanged — restating a merge core is a large collision
// surface for a class with one victim on record — so this is the thing that catches it.
//
// `stuck_fillable_coords` is ADVISORY with a growth gate, not a zero-invariant: it stood
// at 50 when the fix shipped and drains through the nightly cron at up to 300 rows a
// night. Gating at zero would ship red on arrival, which is the cry-wolf shape this file
// has already removed twice.
//
// `stuck_nothing_fillable` is reported and NEVER gated. Those rows are correctly done —
// their city has no coordinates to give — and re-opening them would re-select 240+ rows
// nightly on a table whose every UPDATE fans out through `trg_search_documents_event`.
// A reading of 0 there means the predicate widened to every visited row, which is the
// failure this design avoids, so it is asserted as NON-zero.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/event_geo_derivation_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!res.ok) {
    console.warn(
      `⚠ event_geo_derivation_signals → HTTP ${res.status} (RPC missing? migration 99991790719660)`,
    )
    console.warn('  This check measured NOTHING — it did not pass.')
  } else {
    const sig = (await res.json()) ?? {}
    let sectionOk = true
    // A probe that cannot look must never read as "looked and found none".
    if (sig.probe_ok !== true) {
      console.error('✗ event_geo_derivation_signals returned no probe_ok — the probe is broken, not the corpus')
      FAILED = true
      sectionOk = false
    }
    const far = Number(sig.stale_centroid_far ?? 0)
    if (far > 0) {
      console.error(`✗ ${far} event(s) carry the centroid of a merged-away city that is a DIFFERENT place from the city they are shown on:`)
      for (const ex of (Array.isArray(sig.stale_centroid_examples) ? sig.stale_centroid_examples : []).slice(0, 10)) {
        console.error(`    ${ex.dead} → now on ${ex.city} (${ex.km} km)`)
      }
      console.error('  → merge_cities does not re-derive coordinates. Clear them on the affected events so the nightly fill re-derives from the surviving city.')
      FAILED = true
      sectionOk = false
    }

    // Advisory + growth. 50 measured when 99991790719660 shipped.
    const BASELINE_STUCK_FILLABLE = 50
    const stuck = Number(sig.stuck_fillable_coords ?? 0)
    if (stuck > BASELINE_STUCK_FILLABLE) {
      console.error(`✗ events stuck without coordinates their city could supply grew ${BASELINE_STUCK_FILLABLE} → ${stuck} — something is removing coordinates faster than the fill restores them`)
      FAILED = true
      sectionOk = false
    } else if (stuck > 0) {
      console.log(`  ${stuck} event(s) await a coordinate refill (baseline ${BASELINE_STUCK_FILLABLE}, drains at up to 300/night)`)
    }

    // Same shape for the timezone axis. 1 measured when the fix shipped; 99991790714809
    // is why this is watched at all — clearing a timezone stamped from a wrong city
    // leaves a NULL the visit-once cursor could never refill.
    const BASELINE_STUCK_TZ = 1
    const stuckTz = Number(sig.stuck_fillable_tz ?? 0)
    if (stuckTz > BASELINE_STUCK_TZ) {
      console.error(`✗ events stuck without a timezone their city could supply grew ${BASELINE_STUCK_TZ} → ${stuckTz}`)
      FAILED = true
      sectionOk = false
    } else if (stuckTz > 0) {
      console.log(`  ${stuckTz} event(s) await a timezone refill (baseline ${BASELINE_STUCK_TZ})`)
    }

    const done = Number(sig.stuck_nothing_fillable ?? 0)
    if (done === 0) {
      console.error('✗ stuck_nothing_fillable reads 0 — the fill selector has widened to every visited row, which re-selects hundreds of unfillable rows nightly')
      FAILED = true
      sectionOk = false
    }

    if (sectionOk) {
      console.log(
        `✓ event geo derivation clean (${sig.events_with_gap} gap row(s), ${sig.never_visited} never visited, ` +
          `0 stale merged-away centroids, ${done} correctly exhausted)`,
      )
    }
  }
}

// § A paged source that fetches pages and imports nothing — the resume-by-absence treadmill
//
// MEASURED INCIDENT, 2026-10-01. `source-gayout` reported SUCCESS on eight runs
// in one 24h window with `pages_fetched 16, parsed 0` while `already_seen`
// stayed at 352-353 and 377 urls still pended — one event imported in nine
// hours. A gayout page whose date is unannounced carries no Event block, so it
// yields no row, is never "seen", and returns to the HEAD of the work list on
// every run. The run is stopped by its TIME budget long before its page budget,
// so the ~16-page window the clock allows was permanently occupied by those
// pages and the drain could never reach a parseable one again.
//
// NOTHING REPORTED IT. The automation's own status was `success`, the staged
// count simply stopped moving, and no section in this file watched run YIELD. A
// drain that fetches and imports nothing is indistinguishable from a drained
// queue unless the counters are compared — which is what this section does.
//
// SCOPE IS STATED RATHER THAN IMPLIED. Only `source-gayout` emits these
// counters today, so this reads that one automation by slug. A generic sweep
// over every source would match no summary shape and report a reassuring zero —
// the vacuous-check failure this file documents elsewhere. Widen the slug list
// when a second source adopts the same counters.
sourceYield: {
  const SLUG = 'ev_fill_gayout'
  const auto = await getOrReport(
    `admin_automations?slug=eq.${SLUG}&select=id,slug,enabled,last_run_status,consecutive_failures`,
    `${SLUG} registry row`,
  )
  if (auto === null) break sourceYield
  if (auto.length === 0) {
    console.log(`source yield: no ${SLUG} registry row — nothing to check`)
  } else {
    const a = auto[0]
    const runs = await getOrReport(
      `admin_automation_runs?automation_id=eq.${a.id}&started_at=gte.${since24h}` +
        `&select=started_at,status,summary&order=started_at.desc`,
      `${SLUG} runs (24h)`,
    )
    if (runs === null) break sourceYield

    // Reported FIRST: "0 runs examined" is not a clean result, and an empty
    // window reads identically to a healthy one without this line.
    console.log(`source yield (${SLUG}): ${runs.length} run(s) in 24h, enabled=${a.enabled}`)

    // The counters live inside the recorded HTTP response body, which is a JSON
    // STRING nested in the summary — so they are double-escaped once the summary
    // is stringified, and the regex tolerates the escaping backslash. Verified
    // against the real recorded rows, not a hand-written shape.
    const counters = runs.map(r => {
      const body = JSON.stringify(r.summary ?? {})
      const num = k => {
        const m = body.match(new RegExp(`\\\\?"${k}\\\\?":(-?\\d+)`))
        return m ? Number(m[1]) : null
      }
      return {
        at: r.started_at,
        status: r.status,
        pages: num('pages_fetched'),
        parsed: num('parsed'),
        pending: num('pending_before_this_run'),
        never: num('never_attempted'),
        credits: /Insufficient credits/.test(body),
      }
    })

    const measured = counters.filter(c => c.status === 'success' && c.pages !== null)
    const treadmill = measured.filter(c => c.pages > 0 && c.parsed === 0 && (c.pending ?? 0) > 0)

    if (measured.length === 0) {
      console.log('  no successful run recorded counters in the window — yield NOT asserted')
    } else if (treadmill.length >= 3) {
      console.error(
        `✗ ${SLUG}: ${treadmill.length} successful run(s) fetched pages and imported NOTHING while work remained`,
      )
      for (const c of treadmill.slice(0, 3)) {
        console.error(
          `    ${c.at}  pages=${c.pages} parsed=${c.parsed} pending=${c.pending}` +
            (c.never === null
              ? '  (never_attempted absent — deployed function predates the ordering fix)'
              : `  never_attempted=${c.never}`),
        )
      }
      console.error('  → the work list is not advancing. Unparseable pages must sort to the BACK')
      console.error('    (supabase/functions/source-gayout/ordering.ts + ingestion_sources.config.page_attempts),')
      console.error('    or the time-budget window stays pinned to the same head-of-list pages forever.')
      FAILED = true
    } else if (treadmill.length > 0) {
      console.log(`  ⚠ ${treadmill.length} zero-yield run(s) — not yet a pattern, worth watching`)
    } else {
      console.log('  ✓ every successful run that fetched pages imported at least one event')
    }

    // The treadmill's precursor: no never-attempted page left while work pends
    // means every remaining page has already failed at least once.
    const exhausted = measured.filter(c => c.never === 0 && (c.pending ?? 0) > 0)
    if (exhausted.length > 0) {
      console.log(
        `  ⚠ ${exhausted.length} run(s) had no never-attempted page left while ${exhausted[0].pending} urls pended`,
      )
    }

    // Auto-paused AND still failing is legitimate and only warns — the existing
    // auto-pause section already hard-fails the paused-then-RECOVERED shape for
    // every slug, so that rule is not restated here.
    if (!a.enabled) {
      const why = counters.some(c => c.credits)
        ? 'Firecrawl credits exhausted (402) — a billing action, not a code fault'
        : 'reason not visible in the 24h window; read admin_automation_runs.summary'
      console.log(`  ⚠ ${SLUG} disabled after ${a.consecutive_failures} failure(s): ${why}`)
    }
  }
}

// Venue accessibility claims whose citation is not in the text the model was
// shown — description PLUS the prompt's tag line (description alone over-reports
// by 6, measured).
//
// A wrong access claim can strand a disabled person at a door they cannot get
// through, and an invented NEGATIVE one tells them not to bother with a place
// they could have used. This was a warn-at-270 growth gate while that backlog
// existed; 99991791030558 retracted it (259 claims across 150 venues) and the
// producer can no longer emit an unevidenced slug, so it is a ZERO-INVARIANT now.
{
  console.log('')
  console.log('Venue accessibility evidence')
  const res = await fetch(`${BASE}/rest/v1/rpc/venue_accessibility_evidence_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (res.status === 404) {
    console.warn('⚠ venue_accessibility_evidence_signals → HTTP 404 (not applied? migration 99991790879465)')
    console.warn('  This check measured NOTHING — it did not pass.')
  } else if (!res.ok) {
    console.error(`✗ venue_accessibility_evidence_signals → HTTP ${res.status}`)
    FAILED = true
  } else {
    const sig = (await res.json()) ?? {}
    let sectionOk = true
    if (sig.probe_ok !== true) {
      console.error('✗ venue_accessibility_evidence_signals returned no probe_ok — the probe is broken, not the corpus')
      FAILED = true
      sectionOk = false
    }
    const cohort = Number(sig.live_machine_claims ?? 0)
    const venues = Number(sig.live_venues ?? 0)
    console.log(`  cohort: ${cohort} machine-approved accessibility claim(s) live on ${venues} venue(s)`)

    // ZERO-INVARIANT since 99991791030558 retracted the 259-claim backlog.
    //
    // It was a warn-at-270 growth gate while the backlog existed, because a gate
    // that is red on arrival is one people learn to scroll past. The backlog is
    // now gone and the producer cannot emit an unevidenced slug, so zero is both
    // reachable and the only correct reading — any non-zero value is a NEW
    // regression, not a queue to work down. Do not re-baseline this to make CI
    // pass; find the writer.
    const ungrounded = Number(sig.ungrounded_live_claims ?? 0)
    const ungroundedVenues = Number(sig.ungrounded_live_venues ?? 0)
    if (ungrounded > 0) {
      console.error(
        `✗ ${ungrounded} live accessibility claim(s) on ${ungroundedVenues} venue(s) cite a quote that is NOT in the ` +
          `text the model was shown — a disabled reader is being told something no source supports`,
      )
      console.error('  → check amenity-truth-backfill run summaries for accessibility_evidence_refused; the extractor guard may have been bypassed')
      console.error('  → 99991791030558 drove this to 0. It is a zero-invariant: do not re-baseline it.')
      FAILED = true
      sectionOk = false
    }
    console.log(`  ${Number(sig.open_queue_claims ?? 0)} accessibility proposal(s) open for review`)
    if (sectionOk) {
      console.log(`✓ venue accessibility evidence clean (0 ungrounded across ${cohort} live claim(s))`)
    }
  }
}

// § City regions — cities.region_code is the ISO 3166-2 first-level unit.
// The zero-invariants are defects in the vocabulary or in what was written;
// real_without_region_code is a backlog that needs a geocoder / Wikidata P131
// and only warns. The region_name/region_code agreement check is NOT here —
// it costs one resolver call per city (3.9 s measured); 99991791059373
// asserts it once and trg_cities_ab_region_code keeps it by construction.
{
  console.log('')
  console.log('City regions')
  const res = await fetch(`${BASE}/rest/v1/rpc/city_region_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (res.status === 404) {
    console.warn('⚠ city_region_signals → HTTP 404 (not applied? migration 99991791059373)')
    console.warn('  This check measured NOTHING — it did not pass.')
  } else if (!res.ok) {
    console.error(`✗ city_region_signals → HTTP ${res.status}`)
    FAILED = true
  } else {
    const sig = (await res.json()) ?? {}
    let sectionOk = true
    if (sig.probe_ok !== true || !(Number(sig.cities_live) > 0) || !(Number(sig.subdivisions) > 0)) {
      console.error('✗ city_region_signals returned no probe_ok / an empty corpus — the probe is broken, not the data')
      FAILED = true
      sectionOk = false
    }
    const zero = {
      subdivision_root_null: 'geo_subdivisions rows that climb to no first-level unit (a parent loop) — their names resolve to NULL',
      region_code_wrong_country: 'cities carry a region_code from another country',
      numeric_region_name_resolvable: 'cities still show a GeoNames number as region_name although the name is known',
      // 99991791148433: a venue/event/hotel/org copied a number its city can name
      entity_numeric_state_resolvable: 'venues/events/hotels/organizations carry a GeoNames number as state although their city names the region',
    }
    for (const [key, what] of Object.entries(zero)) {
      if (!(key in sig)) {
        console.error(`✗ city_region_signals has no ${key} — the probe changed shape`)
        FAILED = true
        sectionOk = false
        continue
      }
      const n = Number(sig[key])
      if (n > 0) {
        console.error(`✗ ${n} ${what}`)
        FAILED = true
        sectionOk = false
      }
    }
    const backlog = Number(sig.real_without_region_code ?? 0)
    if (backlog > 0) {
      console.warn(
        `⚠ ${backlog} of ${sig.real_cities} real cities have no region_code (needs a geocoder or Wikidata P131 — advisory)`,
      )
    }
    if (sectionOk) {
      console.log(`✓ city regions consistent (${sig.cities_live} live cities, ${sig.subdivisions} subdivisions)`)
    }
  }

  // 99991791721754: region_code filled from Natural Earth admin-1 polygons.
  // The backlog only warns (it drains every 15 min); a filled code from
  // another country is a zero-invariant, and a probe that saw no polygons
  // measured nothing.
  const polyRes = await fetch(`${BASE}/rest/v1/rpc/city_region_polygon_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (polyRes.status === 404) {
    console.warn('⚠ city_region_polygon_signals → HTTP 404 (not applied? migration 99991791721754)')
    console.warn('  This check measured NOTHING — it did not pass.')
  } else if (!polyRes.ok) {
    console.error(`✗ city_region_polygon_signals → HTTP ${polyRes.status}`)
    FAILED = true
  } else {
    const poly = (await polyRes.json()) ?? {}
    if (poly.probe_ok !== true || !(Number(poly.admin1_polygons) > 0) || !('filled_wrong_country' in poly)) {
      console.error('✗ city_region_polygon_signals returned no probe_ok / no polygons — the probe is broken, not the data')
      FAILED = true
    } else if (Number(poly.filled_wrong_country) > 0) {
      console.error(`✗ ${poly.filled_wrong_country} cities got a polygon region_code from another country`)
      FAILED = true
    } else {
      const left = Number(poly.unvisited_with_coords ?? 0)
      if (left > 0) console.warn(`⚠ ${left} cities with coordinates still await the polygon region fill (advisory)`)
      console.log(`✓ polygon region fill: ${JSON.stringify(poly.stamped_by_state ?? {})}`)
    }
  }
}

// § Venue city text — a venue whose own `city` text names ANOTHER existing city
// of its country, and which lies within 15 km of that city, while city_id
// points elsewhere: the Burbank-filed-under-Los-Angeles shape
// (99991790978994). Baseline 399 measured 2026-10-05, mostly suburb-vs-metro
// and worked by hand, so it warns at the baseline and fails only on growth.
// same_name_cities_without_region is a zero-invariant: since 99991791233840 two
// same-name cities in one country are told apart by region_code alone, and an
// uncoded member of such a pair is matched by every region hint.
{
  console.log('')
  console.log('Venue city text')
  // 399 -> 403 on 2026-10-06, measured cause rather than to pass: creating the
  // Charleston SC and Arlington TX twins (99991791233856) made three venues
  // that were ALREADY filed under a neighbour (Dudley's on Ann, Republic Lounge
  // -> North Charleston; Condom Sense -> Mansfield TX) countable for the first
  // time. The fourth is a real new misfiling: Me Nightclub, city text
  // Trondheim, linked to Oslo (written 2026-10-06), left for review.
  //
  // 403 -> 575 on 2026-10-16, the SAME mechanism at 58x the scale and again
  // measured before it was moved. Decomposing the metric's own predicate by when
  // the OTHER city -- the one the venue's `city` text names -- was created:
  //
  //   total                                              575
  //   other city created >= 2026-10-07 (the burst)        233
  //   other city older                                    342
  //   ... of the 233, venue itself predates the burst      233
  //   venues created in the burst themselves                 0
  //
  // So not one of the new rows is a newly misfiled venue. All 233 were ALREADY
  // filed under the wrong same-country city and became COUNTABLE for the first
  // time when the 2026-10-07..13 city-creation burst (nominatim-geocode /
  // photon-location, ~13.5k rows) minted the city their text had been naming all
  // along. The pre-burst population did not grow -- it FELL, 403 -> 342, as rows
  // were worked by hand.
  //
  // The 233 are real misfilings and this does not fix them; it makes them
  // visible-but-tolerated, which is what the advisory warning below is for. The
  // number must not be raised again without the same decomposition: if
  // `venues created in the burst themselves` is ever non-zero, a producer IS
  // filing new venues under the wrong city and that is a failure, not a baseline.
  const VENUE_CITY_TEXT_BASELINE = 575
  const res = await fetch(`${BASE}/rest/v1/rpc/venue_city_text_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (res.status === 404) {
    console.warn('⚠ venue_city_text_signals → HTTP 404 (not applied? migration 99991791233856)')
    console.warn('  This check measured NOTHING — it did not pass.')
  } else if (!res.ok) {
    console.error(`✗ venue_city_text_signals → HTTP ${res.status}`)
    FAILED = true
  } else {
    const sig = (await res.json()) ?? {}
    if (sig.probe_ok !== true || !(Number(sig.venues_linked) > 0)) {
      console.error('✗ venue_city_text_signals returned no probe_ok / no linked venues — the probe is broken, not the data')
      FAILED = true
    } else {
      const n = Number(sig.city_text_names_nearby_other_city)
      const uncoded = Number(sig.same_name_cities_without_region)
      if (!Number.isFinite(n) || !Number.isFinite(uncoded)) {
        console.error('✗ venue_city_text_signals changed shape')
        FAILED = true
      } else {
        if (n > VENUE_CITY_TEXT_BASELINE) {
          console.error(`✗ ${n} venues name a nearby other city in their own city text (baseline ${VENUE_CITY_TEXT_BASELINE}) — a producer is filing venues under the wrong same-country city`)
          FAILED = true
        } else if (n > 0) {
          console.warn(`⚠ ${n} venues name a nearby other city in their own city text (baseline ${VENUE_CITY_TEXT_BASELINE}, advisory — do not raise the baseline to pass)`)
        }
        if (uncoded > 0) {
          console.error(`✗ ${uncoded} same-name city group(s) in one country include a member with no region_code`)
          FAILED = true
        } else {
          console.log(`✓ every same-name city group carries region codes (${sig.venues_linked} linked venues scanned)`)
        }
      }
    }
  }
}

// §23 — map outcomes. Is the map ecosystem producing anything a reader did?
//
// THE DENOMINATOR IS READ AND PRINTED FIRST, before any per-metric number.
// Four zeroes from a table nothing has ever written read exactly like four
// zeroes from a healthy corpus, and `map_events_total_ever` is the only thing
// that separates them.
//
// ARMED BY A DATE, not by a hand-flipped boolean — a boolean is a flag, and
// `src/lib/featureFlags.ts` is three post-mortems about exactly that. Before
// ARMED_AFTER this section DESCRIBES; after it, an empty corpus is a failure,
// because by then the emitters have shipped and silence means they are not
// firing.
{
  // The emitters land in a later PR than the vocabulary and the sentinel, so
  // this is the date after which "no map events at all" stops being the
  // expected state and becomes a defect.
  const ARMED_AFTER = new Date('2026-11-01T00:00:00Z')
  const armed = new Date() >= ARMED_AFTER

  const res = await fetch(`${BASE}/rest/v1/rpc/map_outcome_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })

  if (res.status === 404) {
    // The nightly run checks out `main` and calls the LIVE backend, so in any
    // window where main carries this script and prod has not applied the
    // migration the gate would go red for something that is not a defect.
    console.warn('⚠ map_outcome_signals() not deployed yet (migration 99991791131717?) — skipping §23')
  } else if (!res.ok) {
    // An HTTP 500 here is usually the 8 s statement_timeout, which service_role
    // inherits. Either way it measured NOTHING and must not read as a pass.
    console.error(`✗ map_outcome_signals() returned HTTP ${res.status} — measured nothing`)
    FAILED = true
  } else {
    const sig = (await res.json()) ?? {}
    let sectionOk = true

    // A MISSING key is its own failure, separate from a false one: an
    // undeployed or silently-renamed sentinel must never read as a clean map.
    if (!('probe_ok' in sig)) {
      console.error('✗ map_outcome_signals() response has no probe_ok key — the sentinel was renamed or gutted')
      FAILED = true
      sectionOk = false
    } else if (sig.probe_ok !== true) {
      console.error('✗ map_outcome_signals() probe_ok is not true')
      FAILED = true
      sectionOk = false
    }

    const total = Number(sig.map_events_total_ever ?? 0)
    const neverSeen = Array.isArray(sig.types_never_seen) ? sig.types_never_seen : []
    const present = Array.isArray(sig.event_types_present_7d) ? sig.event_types_present_7d : []

    // THE DENOMINATOR, printed before the six numbers.
    console.log(
      `  map outcomes: ${total} events ever, ${sig.map_events_7d ?? 0} in 7d, ` +
        `${present.length} of 6 types seen`,
    )

    if (armed && total === 0) {
      console.error(
        '✗ no map outcome events have EVER been recorded, and the emitters were ' +
          `due before ${ARMED_AFTER.toISOString().slice(0, 10)} — either nothing emits, or ` +
          'the consent gate is rejecting everything',
      )
      FAILED = true
      sectionOk = false
    }

    // THE BYPASS DETECTOR. `useTrackEvent` always resolves a session_id or a
    // user_id and never neither, so both-null can only come from a writer that
    // skipped the hook — and therefore skipped analyticsAllowed().
    const noActor = Number(sig.map_events_no_actor_24h ?? 0)
    if (noActor > 0) {
      console.error(
        `✗ ${noActor} map events in 24h have neither user_id nor session_id — a writer is ` +
          'bypassing the consent gate',
      )
      FAILED = true
      sectionOk = false
    }

    // The whole vocabulary rejected: the CHECK and the TS union have drifted and
    // every insert is being refused. This is the signup_validation_error shape,
    // where "zero" was read as a fact about users.
    if (total > 0 && neverSeen.length === 6) {
      console.error(
        '✗ all six map event types are unseen while the table has rows — the CHECK is ' +
          'rejecting the whole map vocabulary',
      )
      FAILED = true
      sectionOk = false
    }

    // GROWTH, not depth. The missing-type set can only shrink as emitters ship,
    // so a rising count means one stopped firing.
    if (armed && total > 0 && neverSeen.length > 0) {
      console.warn(`⚠ map event types never seen: ${neverSeen.join(', ')} (advisory until each emitter ships)`)
    }

    const missingSurface = Number(sig.map_detail_open_missing_surface_24h ?? 0)
    if (missingSurface > 0) {
      console.warn(
        `⚠ ${missingSurface} map_detail_open events in 24h carry no metadata.surface, so they ` +
          'cannot be read per surface',
      )
    }

    // Routes: `guide_picks_maintain()` tombstones a deleted target nightly, so a
    // PUBLISHED route can acquire a gap with no editor action. null means the
    // guides route migration has not applied, which is not a defect.
    const orphanRoutes = sig.published_routes_with_orphaned_stops
    if (orphanRoutes === null || orphanRoutes === undefined) {
      console.log('  (guides.is_route not present yet — route-stop check skipped)')
    } else if (Number(orphanRoutes) > 0) {
      console.error(
        `✗ ${orphanRoutes} published route(s) have an orphaned stop — the nightly janitor ` +
          'tombstoned a target and the route now has a gap',
      )
      FAILED = true
      sectionOk = false
    }

    if (sectionOk) {
      if (!armed) {
        console.log(`✓ map outcomes sentinel live (describing only until ${ARMED_AFTER.toISOString().slice(0, 10)})`)
      } else {
        console.log('✓ map outcomes consistent')
      }
    }
  }
}

// § Logo provenance — a venue must never publish another company's mark.
//
// `enrich-logos` probes logo.dev with the registrable domain of a row's
// `website`, and for much of this corpus that website is a Facebook page, a
// shortened link, a free site-builder subdomain or a directory listing. logo.dev
// answers those correctly, with the PLATFORM's logo: measured before the guard,
// ONE image sat on 558 venues (fetched and read — Facebook's blue "f"), another
// on 381 (TinyURL's wordmark), and GayCities' mark on 4,169 of the 4,306 events
// that had a logo at all.
//
// TWO ARMS, deliberately gated differently.
//   `platform_logo_rows` is a ZERO-INVARIANT. The producer refuses these before
//   probing, so any non-zero means a writer bypassed the guard or the repair
//   regressed.
//   `unknown_platform_groups` is ADVISORY and must stay that way. It finds the
//   platform the vocabulary has not learned yet — one image across four or more
//   DIFFERENT registrable domains — and the remedy is a human reading the group
//   and adding a vocabulary row, not a threshold change. Gating it would be
//   wrong on its face: genuine multi-site operators exist in this corpus (Grupo
//   Arena across three domains, the SF AIDS Foundation across three), which is
//   why the bound is four and why a hit is a question rather than a verdict.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/logo_platform_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })

  if (res.status === 404) {
    // The nightly run checks out `main` and calls the LIVE backend, so a window
    // where main carries this script and prod has not applied the migration must
    // not read as a defect.
    console.warn('⚠ logo_platform_signals() not deployed yet (migration 99991791144831?) — skipping')
  } else if (!res.ok) {
    // Usually the 8 s statement_timeout, which service_role inherits. Either
    // way it measured NOTHING and must not read as a pass.
    console.error(`✗ logo_platform_signals() returned HTTP ${res.status} — measured nothing`)
    FAILED = true
  } else {
    const sig = (await res.json()) ?? {}
    let sectionOk = true

    if (sig.probe_ok !== true) {
      console.error('✗ logo_platform_signals() has no probe_ok — the sentinel was renamed or gutted')
      FAILED = true
      sectionOk = false
    }

    // THE DENOMINATOR FIRST. Zero platform logos from an EMPTY vocabulary reads
    // exactly like zero from a guarded corpus, and this is the only number that
    // separates them.
    const vocab = Number(sig.vocabulary_size ?? 0)
    const rows = sig.platform_logo_rows ?? {}
    const unknown = Array.isArray(sig.unknown_platform_groups) ? sig.unknown_platform_groups : []
    const offending = Object.values(rows).reduce((a, b) => a + Number(b || 0), 0)
    console.log(
      `  logo provenance: ${vocab} platform domains known, ${offending} rows on a platform logo, ` +
        `${unknown.length} unknown-platform group(s)`,
    )

    if (vocab === 0) {
      console.error(
        '✗ logo_platform_domains is EMPTY — the producer guard is a no-op and this section measures nothing',
      )
      FAILED = true
      sectionOk = false
    }

    for (const [table, n] of Object.entries(rows)) {
      if (Number(n) > 0) {
        console.error(
          `✗ ${n} ${table} rows publish a logo taken from a platform domain — ` +
            'a writer bypassed the enrich-logos guard, or the repair regressed',
        )
        FAILED = true
        sectionOk = false
      }
    }

    // Advisory, and NAMED rather than merely counted: a bare number cannot be
    // acted on, and the action is to read the group and decide whether it is a
    // platform or a genuine multi-site operator.
    if (unknown.length > 0) {
      console.warn(`⚠ ${unknown.length} logo(s) shared across 4+ registrable domains — possible unknown platform:`)
      for (const g of unknown.slice(0, 5)) {
        console.warn(`    ${g.venues} venues across ${g.domains} domains, e.g. ${g.example_host}`)
      }
    }

    if (sectionOk) console.log('✓ logo provenance clean')
  }
}

// § Venue location vs its own sources — a moved venue keeps its old address.
//
// commit_venue_staging_item is fill-if-empty, so a newer source carrying a
// venue's NEW address can never replace the stale one, and nothing records the
// disagreement. Found on the Atlanta Eagle (2026-10-04): gayout had the new
// address for a week while the page served the old bar. ADVISORY ONLY — a
// >1 km disagreement is as often a centroid fallback or a bad merge as a real
// move, so the remedy is a human reading the sample, and flagging rows
// needs_attention would demote them to draft. Hard-fails only when the probe
// measured nothing.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/venue_source_location_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (res.status === 404) {
    console.warn('⚠ venue_source_location_signals() not deployed yet (migration 99991791188290?) — skipping')
  } else if (!res.ok) {
    console.error(`✗ venue_source_location_signals() returned HTTP ${res.status} — measured nothing`)
    FAILED = true
  } else {
    const sig = (await res.json()) ?? {}
    const checkable = Number(sig.venues_checkable ?? 0)
    if (sig.probe_ok !== true || checkable === 0) {
      console.error('✗ venue_source_location_signals() measured nothing (no probe_ok or 0 checkable venues)')
      FAILED = true
    } else {
      const n = Number(sig.venues_disagreeing_1km ?? 0)
      console.log(
        `  venue location vs sources: ${checkable} checkable, ${n} with a source >1 km away ` +
          `(${sig.venues_disagreeing_1_20km ?? '?'} within 1-20 km, ${sig.venues_disagreeing_newer_source ?? '?'} from a newer source)`,
      )
      if (n > 0) {
        console.warn('⚠ venues whose own sources disagree on location (possible moves) — read before acting:')
        for (const x of (Array.isArray(sig.sample) ? sig.sample : []).slice(0, 5)) {
          console.warn(`    ${x.slug}: "${x.stored_address}" vs ${x.source_slug} "${x.source_address}" (${x.distance_m} m)`)
        }
      }
    }
  }
}

// §25 — the venue category reclassifier: is it DRAINED, or BLIND?
//
// AFTER 99991791179763 THOSE TWO STATES RETURN THE SAME NUMBER. That migration fixed a
// visit-once cursor which made the engine examine ZERO rows for months while its cron
// reported success nightly. Verified on prod right after it applied, the healthy engine
// now ALSO returns `examined: 0` — because the work is done. So the symptom and the
// healthy reading are byte-identical, no check on `examined` can tell them apart, and
// that is exactly how the defect survived unnoticed.
//
// `mappable_still_other` is the quantity that CAN: venues sitting at `other` whose sole
// provider category the mapping could resolve. 0 while the cursor works, climbing as soon
// as it regresses. Measured 0 on prod, so it is a real zero-invariant rather than a
// baseline nobody re-reads.
//
// IT IS AGE-GATED, NOT LEVEL-GATED, and that is load-bearing rather than stylistic.
// Venue creation does NOT happen at the 03:00 ingest cron: measured over 7 days, 12,228 of
// 12,275 new venues were created between 17:00 and 20:00 UTC, and such a row is
// legitimately uncategorised until the 03:35 reclassify. This scheduled run is safe only
// because 03:35 precedes 06:00 — a `workflow_dispatch` at 19:00 on a level-gated count
// would go red on rows minutes old. So the sentinel anchors on the last RECORDED
// reclassify run rather than on any interval, and `last_reclassify_at` is printed: a NULL
// there means nothing can be proven unreached, so the 0 is an absence of evidence.
//
// THE DENOMINATORS GATE TOO. Zero stuck rows over an emptied mapping is not a clean
// corpus — it is a disabled tier with every count reading fine.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/venue_category_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })

  if (res.status === 404) {
    // The nightly run checks out `main` and calls the LIVE backend, so in any window
    // where main carries this script and prod has not applied the migration the gate
    // would go red for something that is not a defect.
    console.warn('⚠ venue_category_signals() not deployed yet (migration 99991791183126?) — skipping §25')
  } else if (!res.ok) {
    // An HTTP 500 here is usually the 8 s statement_timeout, which service_role inherits.
    // Either way it measured NOTHING and must not read as a pass.
    console.error(`✗ venue_category_signals() returned HTTP ${res.status} — measured nothing`)
    FAILED = true
  } else {
    const sig = await res.json()
    let sectionOk = true

    if (sig?.probe_ok !== true) {
      console.error('✗ venue_category_signals() did not report probe_ok — it measured nothing')
      FAILED = true
      sectionOk = false
    } else {
      // Denominators FIRST, printed whether or not anything is wrong.
      console.log(
        `  venue categories: ${sig.mapping_rows} provider tag(s) mapped, ${sig.noise_rows} noise token(s), ` +
          `${sig.stamped_total} venue(s) categorised from a source tag, ` +
          `${sig.other_live} live still 'other' (${sig.other_total} incl. archived), ` +
          `last reclassify ${sig.last_reclassify_at ?? 'NEVER RECORDED'}`,
      )

      if (!sig.last_reclassify_at) {
        // Not a defect in the tier, but the age anchor is missing, so mappable_still_other
        // is 0 because nothing can be proven unreached — absence of evidence. Warn rather
        // than fail: the registry not recording a run is its own subsystem's problem.
        console.warn(
          "⚠ venue_category_reclassify has no recorded last_run_at — mappable_still_other reads 0 because " +
            'nothing can be proven unreached, not because the corpus is clean',
        )
      }

      if (!(sig.mapping_rows > 0)) {
        console.error(
          '✗ the venue category mapping is EMPTY — the source-beats-name tier is disabled, and ' +
            'mappable_still_other reads 0 for that reason rather than because the corpus is clean',
        )
        FAILED = true
        sectionOk = false
      }

      if (sig.rejected_tag_in_mapping > 0) {
        console.error(
          `✗ ${sig.rejected_tag_in_mapping} REFUSED provider tag(s) are in the venue category mapping. ` +
            'restaurants / theaters / spas / ice cream / social service organizations / gay & lesbian bars ' +
            'were each rejected on a measured error rate — read 99991791183126 before re-adding one.',
        )
        FAILED = true
        sectionOk = false
      }

      if (sig.mappable_still_other > 0) {
        console.error(
          `✗ ${sig.mappable_still_other} venue(s) sit at category='other' while the mapping can resolve ` +
            'their sole provider category — run_venue_category_reclassify is not reaching them. ' +
            'Do NOT baseline this number: it is the only thing separating a DRAINED engine ' +
            '(examined:0, healthy) from a BLIND one (examined:0, the 99991791179763 defect).',
        )
        FAILED = true
        sectionOk = false
      }
    }

    if (sectionOk) console.log('✓ venue category tier reaching every mappable row')
  }
}

// § Venue city vs its own coordinates (2026-10-07, 99991791356737).
//
// commit_venue_staging_item resolved a city by NAME, falling back to the largest
// same-name city anywhere on earth when the source's own country held none —
// "Parc Jules Descampe, Waterloo" (Belgium) landed on Waterloo, USA. The fallback
// is now corroborated by the venue's coordinates and a city more than 100 km away
// is refused. This section watches the outcome.
//
// The historical backlog (2,308 measured, half of it the 2026-10-05 gays-cruising
// import) is a WARNING, not a gate: it can only be worked down by a repair, and a
// red that ships red gets scrolled past. A broken probe is a hard fail, because
// "zero over 100 km" from a probe that cannot look must never read as clean.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/venue_city_coord_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!res.ok) {
    console.warn(`⚠ venue_city_coord_signals → HTTP ${res.status} (RPC missing? migration 99991791356737)`)
    console.warn('  This check measured NOTHING — it did not pass.')
  } else {
    const s = (await res.json()) ?? {}
    if (s.probe_ok !== true) {
      console.error('✗ venue_city_coord_signals returned no probe_ok — the probe is broken')
      FAILED = true
    } else if (Number(s.links_checkable ?? 0) < 1000) {
      console.error(`✗ only ${s.links_checkable} venue→city link(s) carry coordinates on both sides — the check is measuring almost nothing`)
      FAILED = true
    } else {
      const over = Number(s.over_100km ?? 0)
      const recent = Number(s.over_100km_created_last_7d ?? 0)
      if (over > 0) {
        console.warn(
          `⚠ ${over} venue(s) sit over 100 km from their linked city (${recent} created in the last 7 days) ` +
            `of ${s.links_checkable} checkable — the coordinates are usually right and the city is a same-name namesake`,
        )
      } else {
        console.log(`✓ venue→city links: ${s.links_checkable} checkable, none over 100 km`)
      }
    }
  }
}

// ---------------------------------------------------------------------------
// §  Glossary photography: licensed, unique, and gated (2026-10-10)
// ---------------------------------------------------------------------------
//
//     Glossary photos were retired on 2026-08-28 (20261003100000) and
//     re-introduced on 2026-10-10 under a write-time contract. The retirement's
//     own header explains what went wrong: the photos were sourced by "taking
//     the TOP-1 Pexels/Unsplash hit for a keyword-mapped tag name — no scoring,
//     no content-match check — and 1,262 of them with no recoverable license".
//
//     `active_tags_with_image_url` used to be a zero-gate in
//     scripts/tag-hygiene-baseline.json and is now ADVISORY there, because the
//     count is coverage and is meant to grow. That is only safe because the
//     invariants it stood in for became structural, which is exactly what that
//     file's own note prescribes — "gate on AGE or on a write-time invariant,
//     never on a level". This section is the other half of that trade: it
//     watches the invariants rather than the level.
//
//     EVERY COUNT HERE IS A ZERO-INVARIANT WITH NO BASELINE, deliberately
//     unlike the disowned-prose ratchet above. There is no backlog to work
//     down: `zz_enforce_tag_image_contract` refuses an unlicensed, unattributed,
//     alt-less, data:-URI, unknown-source, stock-on-adult or
//     explicit-on-non-adult image at write time, and `tag_cover_one_tag_uniq`
//     refuses one asset on two tags. A non-zero therefore does not mean "work to
//     do", it means the enforcement was BYPASSED — a dropped trigger, a disabled
//     index, or a superuser write around both.
//
//     WHICH IS WHY `trigger_attached` AND `uniq_index_present` ARE REPORTED
//     SEPARATELY FROM THE COUNTS. An undeployed enforcement layer and a clean
//     corpus both produce zeroes, and conflating them is the
//     `accessibility_contradictions` lesson: a sentinel that cannot tell "no
//     defects" from "not installed" reports the wrong one on the day it matters.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/tag_image_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 200)
    console.error(
      `✗ tag_image_signals → HTTP ${res.status} (migration 99991791616269 not applied? ` +
        `PGRST202 = the function does not exist) ${detail}`,
    )
    FAILED = true
  } else {
    const ti = (await res.json()) ?? {}
    if (ti.probe_ok !== true) {
      console.error(
        `✗ tag_image_signals did not report probe_ok — the sentinel itself is broken${ti.error ? `: ${ti.error}` : ''}`,
      )
      FAILED = true
    } else if (ti.trigger_attached !== true || ti.uniq_index_present !== true) {
      // Checked BEFORE the counts, because without these the zeroes below are
      // not a measurement of anything.
      console.error(
        `✗ glossary photography enforcement is not installed: ` +
          `trigger_attached=${ti.trigger_attached}, uniq_index_present=${ti.uniq_index_present}`,
      )
      console.error('  Every count below is meaningless while this is false. Check 99991791616269.')
      FAILED = true
    } else {
      const invariants = [
        ['unlicensed', 'published images with no licence/attribution/source'],
        ['missing_alt', 'published images with no alt text'],
        ['not_https', 'published images that are not https (the retired data: URI shape)'],
        ['unknown_source', 'published images from an unknown source'],
        ['stock_on_adult', 'stock photographs on an adult or sensitive tag (a licence breach)'],
        ['explicit_ungated', 'explicit images on a tag with no adult flag'],
        ['cover_asset_reused', 'assets illustrating more than one glossary entry'],
        ['legacy_tag_links', 'orphaned pre-retirement tag asset links'],
      ]
      let clean = true
      for (const [key, label] of invariants) {
        const n = Number(ti[key] ?? 0)
        if (n > 0) {
          console.error(`✗ tag_image_signals.${key} = ${n} — ${label}`)
          console.error(
            '  This is structurally impossible while the contract trigger and unique index are live, ' +
              'so a non-zero means one of them was bypassed, not that there is a backlog.',
          )
          FAILED = true
          clean = false
        }
      }
      if (clean) {
        const pub = Number(ti.published_active ?? 0)
        const exp = Number(ti.explicit_published ?? 0)
        const open = Number(ti.review_open ?? 0)
        console.log(
          `✓ glossary photography: ${pub} published (${exp} explicit, gated), ` +
            `${open} awaiting review, every invariant clean`,
        )
        // Coverage and queue depth WARN at most. Depth cannot distinguish a
        // queue being worked from one being abandoned, which is why the rule
        // that matters is the human decision RATE in review_queue_signals —
        // reported there, not re-derived here.
        if (open > 400) {
          console.warn(
            `⚠ ${open} glossary photo proposals are open. Review at /admin/inbox?queue=quality; ` +
              'the producer skips a tag that already has an open row, so this is depth, not churn.',
          )
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// §  Glossary coverage: pictures and descriptions (2026-12-24, 99991798119310)
// ---------------------------------------------------------------------------
//
//     tag_image_signals() counts defects in PUBLISHED photos, so a glossary
//     with no photos reads clean there. This reports the backlog itself --
//     overall and for the terms the interests & boundaries checklist links --
//     and only WARNS on it: it can be driven down only by a person choosing
//     each image. A broken probe hard-fails, because a dead probe and a
//     covered corpus are both just numbers.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/tag_glossary_coverage_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (res.status === 404) {
    console.warn('⚠ tag_glossary_coverage_signals not deployed yet (99991798119310)')
  } else if (!res.ok) {
    console.error(`✗ tag_glossary_coverage_signals → HTTP ${res.status} ${(await res.text()).slice(0, 200)}`)
    FAILED = true
  } else {
    const g = (await res.json()) ?? {}
    if (g.probe_ok !== true || !(Number(g.active_total) > 0)) {
      console.error(`✗ tag_glossary_coverage_signals reported nothing: ${JSON.stringify(g).slice(0, 200)}`)
      FAILED = true
    } else {
      console.log(
        `✓ glossary coverage: ${g.no_image}/${g.active_total} without image, ` +
          `${g.no_description} without description, ${g.thin_description} thin; ` +
          `checklist ${g.checklist_no_image}/${g.checklist_total} without image, ` +
          `${g.checklist_inactive_targets} links to inactive tags`,
      )
      if (Number(g.checklist_inactive_targets) > 0) {
        console.warn('⚠ kink_items.glossary_tag_slug points at inactive tags — the checklist links to a page that does not render')
      }
      if (Number(g.no_description) > 0) {
        console.warn(`⚠ ${g.no_description} active glossary terms have no description at all`)
      }
    }
  }
}

// ---------------------------------------------------------------------------
// §  A city is published when something OUTSIDE this database agrees it exists
//     (2026-10-13, 99991791903202)
// ---------------------------------------------------------------------------
//
//     `cities.seo_indexable` carries `DEFAULT true` and `city_resolve_or_create`
//     -- every city creator's only door -- did not mention the column at all, so
//     the publication decision for a city nobody had ever corroborated was made
//     by a DDL default. Measured the day this shipped: 13,125 cities created in
//     30 days by the venue geocoder, 33 of them with an external identifier,
//     12,955 of them indexable; and 12,893 of the whole 13,611-row cohort were
//     created in the preceding SEVEN days. A burst, not an old backlog.
//
//     THE DENOMINATORS ARE READ FIRST, AND THAT IS NOT DECORATION.
//     `published_without_identity_recent` reading 0 is equally true of a working
//     gate, of a geocoder that has stopped creating cities at all, and of a
//     probe that cannot see the column. Only `created_recent` separates them, so
//     a zero over an empty denominator is reported as untested rather than
//     clean -- the `would_merge: 0` lesson, one engine over.
//
//     `cohort_total` NEVER GATES. It is the standing disposition backlog, it can
//     only fall by hand or as `city_qid_gap_link` works through it, and gating
//     on a level that cannot be driven to zero by this change ships red on
//     arrival and gets scrolled past.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/city_publication_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 200)
    console.error(
      `✗ city_publication_signals → HTTP ${res.status} (migration 99991791903202 not applied? ` +
        `PGRST202 = the function does not exist) ${detail}`,
    )
    FAILED = true
  } else {
    const cp = (await res.json()) ?? {}
    if (cp.probe_ok !== true) {
      console.error(
        `✗ city_publication_signals did not report probe_ok — the sentinel itself is broken${cp.error ? `: ${cp.error}` : ''}`,
      )
      FAILED = true
    } else if (cp.resolver_sets_seo_indexable !== true) {
      // Checked BEFORE the count, because without the gate on the function the
      // count below is not a measurement of a gate — it is a measurement of
      // whatever the geocoder happened to create today.
      console.error(
        '✗ city_resolve_or_create no longer sets seo_indexable from the identifier — the gate was ' +
          'dropped by a CREATE OR REPLACE, so every new city publishes on a DDL default again',
      )
      FAILED = true
    } else {
      const made = Number(cp.created_recent ?? 0)
      const bad = Number(cp.published_without_identity_recent ?? 0)
      const withId = Number(cp.created_recent_with_identity ?? 0)
      const cohort = Number(cp.cohort_total ?? 0)
      // The window, printed with every reading. 99991791906577 anchored its lower bound at the
      // gate's own install moment, because the original rolling 2 days STRADDLED the deploy and
      // counted 2,679 rows created before the gate existed -- this section's first scheduled run
      // would have hard-failed on rows the gate could not have governed.
      const since = cp.gate_since ? String(cp.gate_since) : '(window not reported)'
      if (made === 0) {
        // Not a pass and not a failure: there is nothing to have gated.
        console.warn(
          `⚠ no city has been created since the gate landed (${since}), so the publication gate is ` +
            'UNTESTED. A zero here is absence of evidence, not evidence of a working gate.',
        )
      } else if (bad > 0) {
        console.error(
          `✗ city_publication_signals.published_without_identity_recent = ${bad} of ${made} ` +
            `cities created since ${since} — a city was published with neither a wikidata_qid ` +
            'nor a wikipedia_title',
        )
        console.error(
          '  The gate is on city_resolve_or_create, so a non-zero means a DIFFERENT writer set ' +
            'seo_indexable after creation. The known one is run_city_trust_recompute, whose ' +
            "ghost-restore arm republishes a row that was empty at a nightly pass and later " +
            'gained content; anything else is a new writer. Find it in content_revisions before ' +
            'changing this gate.',
        )
        FAILED = true
      } else {
        console.log(
          `✓ city publication gate: ${made} cities created since ${since}, ${withId} with an ` +
            `external identifier, 0 published without one`,
        )
        // Advisory only, and deliberately so — see the note above.
        if (cohort > 0) {
          console.warn(
            `⚠ ${cohort} indexable cities still carry no external identifier. This is the standing ` +
              'backlog the gate stops GROWING; it falls as city_qid_gap_link resolves them, and it ' +
              'is not a regression in this change.',
          )
        }
      }
    }

    // ---- the published-but-empty window (99991791910834) ----
    //
    // Deliberately NOT nested inside the resolver-gate branch above: that one short-circuits the
    // whole ladder, so a dropped re-open arm would be invisible for as long as the resolver gate
    // was also broken. Two independent producers want two independent readings.
    //
    // `run_city_trust_recompute` has deindexed zero-content cities since 20260821051221, but its
    // scope only re-opened a city that CHANGED or went 30 days unverified -- and losing a venue
    // never writes the city row, so a city that lost its last venue stayed published and empty for
    // up to a month. Measured when the arm shipped: 33 such rows, oldest created 2026-04-21, every
    // one carrying a trust_score the classifier only assigns to a NON-empty row.
    if (cp.probe_ok === true) {
      if (cp.recompute_has_reopen_arm !== true) {
        // Before the counts, for the same reason as the resolver gate: without the arm the counts
        // below measure whatever last night happened to touch, not a working engine.
        console.error(
          '✗ run_city_trust_recompute lost its empty-shell re-open arm — a CREATE OR REPLACE ' +
            'dropped it (migration 99991791910834), so a city that loses its last venue is ' +
            'published and empty again until the 30-day refresh',
        )
        FAILED = true
      } else {
        const emptyNow = Number(cp.empty_published ?? 0)
        const emptyStale = Number(cp.empty_published_stale ?? 0)
        if (emptyStale > 0) {
          console.error(
            `✗ city_publication_signals.empty_published_stale = ${emptyStale} — a city has been ` +
              'published with zero venues and zero events for longer than a nightly pass, so the ' +
              'arm is live in the source but is not reaching it',
          )
          console.error(
            '  Check that city_trust_recompute is enabled AND still scheduled: auto-pause sets ' +
              'enabled=false while pg_cron keeps firing, and a paused-then-recovered row reads ' +
              'exactly like a deliberate retirement. Read the `recreated` list from ' +
              'sync_automations_to_cron rather than assuming a re-enable worked.',
          )
          FAILED = true
        } else {
          console.log('✓ no city has been published empty for longer than a nightly pass')
          // ADVISORY, and it must stay that way: every city is empty at creation, so a row sits
          // here legitimately between being created (or losing its last venue) and the next
          // 03:45 pass. Gating on this level fires on correct behaviour.
          if (emptyNow > 0) {
            console.warn(
              `⚠ ${emptyNow} published cities currently have no venues and no events. This is the ` +
                'one-pass window, not a defect — the recompute deindexes them on its next run.',
            )
          }
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// §  The admin review queue serves its corpus-wide counts from a cache
//    (2026-10-14, 99991792000410)
// ---------------------------------------------------------------------------
// get_admin_review_queue and get_admin_review_summary both used to aggregate a
// 41-view union over ~327k rows on every /admin page load. Measured in
// pg_stat_statements before the fix: 546 calls at mean 4856ms and max 7995ms,
// plus 141 at mean 5059ms / max 7851ms -- a max pinned against PostgREST's 8s
// statement_timeout, i.e. 500s, which is what reds `Critical paths` via
// e2e/admin-inbox-renders.spec.ts. The counts now come from
// admin_review_queue_counts, refreshed by a */2 cron.
//
// The thing that can rot is the REFRESH, not the read: a stale cache serves
// confidently wrong totals and nothing on the page says so.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/admin_review_counts_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (res.status === 404) {
    // The nightly run checks out `main` and calls the LIVE backend, so a window
    // where main carries this script and prod has not applied the migration is
    // not a defect.
    console.warn('⚠ admin_review_counts_signals() not deployed yet (migration 99991792000410?) — skipping')
  } else if (!res.ok) {
    console.error(`✗ admin_review_counts_signals() returned HTTP ${res.status} — measured nothing`)
    FAILED = true
  } else {
    const sig = await res.json()
    if (sig?.probe_ok !== true) {
      console.error('✗ admin_review_counts_signals() probe_ok is not true — measured nothing')
      FAILED = true
    } else {
      // DENOMINATORS FIRST. Zero missing sources over an empty cache, a cache
      // nobody refreshes, and a healthy one all return the same reassuring 0.
      const rows = Number(sig.rows ?? 0)
      const active = Number(sig.sources_active ?? 0)
      console.log(`  review counts cache: ${rows} rows / ${active} active sources`)
      if (active <= 0) {
        console.error('✗ admin_review_sources reports 0 active sources — the cache invariant below is vacuous')
        FAILED = true
      } else if (rows <= 0) {
        console.error(
          '✗ the review counts cache is EMPTY. Every corpus-wide total on /admin reads 0, ' +
            'which on a ~327k backlog is a confident lie rather than a visible outage. ' +
            'Run select public.refresh_admin_review_queue_counts();',
        )
        FAILED = true
      } else if (Number(sig.sources_missing ?? 0) !== 0) {
        console.error(
          `✗ ${sig.sources_missing} active review sources have no cached counts row, so their ` +
            'badges read 0. The refresh drives FROM admin_review_sources with a LEFT JOIN ' +
            'precisely so a zero-item source still gets a row (20 of 41 are empty) — a ' +
            'non-zero here means that join was narrowed to an inner one.',
        )
        FAILED = true
      } else if (Number(sig.refresh_cron_active ?? 0) !== 1) {
        console.error(
          '✗ the admin_review_counts_refresh cron is absent or inactive, so the cache is frozen. ' +
            'An action->>\'type\'=\'rpc\' row carries no command the reconciler can reschedule ' +
            'from, so re-enabling the registry row alone leaves it on-but-unscheduled.',
        )
        FAILED = true
      } else {
        // STALENESS IS THE DEFECT THAT LOOKS LIKE HEALTH, so it gates on AGE and
        // not on a level. The cron runs every 3 hours (99991798048343); one missed tick is
        // noise, two are a dead refresher serving numbers nobody can tell are old.
        const age = Number(sig.oldest_age_seconds ?? 0)
        if (age > ADMIN_REFRESH_MAX_AGE_S) {
          console.error(
            `✗ the oldest cached review count is ${Math.round(age / 60)} minutes old against a 3-hourly ` +
              'cron. The page is serving stale totals and showing no sign of it; check ' +
              'cron.job_run_details for admin_review_counts_refresh.',
          )
          FAILED = true
        } else {
          console.log(`✓ review queue counts cached for all ${active} sources, oldest ${age}s old`)
          if (age > 3 * 3600 + 600) {
            console.warn(
              `⚠ oldest cached review count is ${Math.round(age / 60)} min old — at least one ` +
                'missed 3-hourly tick, but inside the gate.',
            )
          }
        }
      }
    }
  }
}

// The dedup sweep writes down WHY a merge threw and nothing read it. On
// 2026-10-16 its own run row carried
//   {"type":"venue","capped":46,"auto_merged":0,
//    "merge_error":"record \"new\" has no field \"entity_type\"", ...}
// while cron.job_run_details said `succeeded`, last_run_status said `success` and
// consecutive_failures stayed 0 — so auto-pause could never fire and this would
// have run indefinitely. The venue section above literally tells a human to "read
// `merge_error` in its result", which is the definition of a signal nothing
// automates. dedup_sweep_error_signals() automates it.
{
  console.log('')
  console.log('Dedup sweep merge errors')
  const res = await fetch(`${BASE}/rest/v1/rpc/dedup_sweep_error_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!res.ok) {
    console.warn(
      `⚠ dedup_sweep_error_signals → HTTP ${res.status} (RPC missing? migration 99991792188826)`,
    )
    console.warn('  This check measured NOTHING — it did not pass.')
  } else {
    const s = (await res.json()) ?? {}

    // "Could not look" must never read as "looked and found none" — an absent run,
    // a revoked grant and a clean sweep otherwise all return the same 0.
    if (s.probe_ok !== true) {
      console.error('✗ dedup_sweep_error_signals: probe_ok is not true — no sweep run carries a results summary')
      console.error('  Nothing below was measured.')
      FAILED = true
    } else if (!('errors_blocking' in s) || !('types_missing_auto_merged' in s)) {
      // An absent key reads as undefined and skips its own comparison silently.
      console.error('✗ dedup_sweep_error_signals is missing the keys this gate reads — the probe is broken')
      FAILED = true
    } else {
      const types = Number(s.types_reported ?? 0)
      const blocking = Number(s.errors_blocking ?? 0)
      const benign = Number(s.errors_benign ?? 0)
      const shapeDrift = Number(s.types_missing_auto_merged ?? 0)
      const ageH = Number(s.run_age_hours ?? 0)
      const details = Array.isArray(s.error_details) ? s.error_details : []

      // Reported FIRST: zero types parsed reads exactly like a sweep with no
      // errors. The sweep covers 12 entity types.
      if (types < 2) {
        console.error(`✗ dedup sweep summary parsed ${types} entity type(s) — the probe measured nothing`)
        FAILED = true
      }

      // Every error is printed whether or not it gates, because the benign/genuine
      // split below is a heuristic and a human reading the message can see past it.
      for (const d of details) {
        const line = `${d.type}: ${d.merge_error} (auto_merged ${d.auto_merged}, capped ${d.capped})`
        if (d.blocking) console.error(`  ✗ ${line}`)
        else console.warn(`  ⚠ ${line}`)
      }

      if (blocking > 0) {
        console.error(
          `✗ ${blocking} entity type(s) in the last dedup sweep threw and merged NOTHING ` +
            `(that run is ${ageH}h old — check it is describing last night before acting)`,
        )
        console.error('  The sweep catches these per type and still books last_run_status=success, so')
        console.error('  consecutive_failures stays 0 and auto-pause never fires — it will not self-report.')
        console.error('  A merge core is broken for those types. Read the message above, not the run status.')
        FAILED = true
      }

      // The one state in which the auto_merged split cannot be trusted at all.
      if (shapeDrift > 0) {
        console.error(`✗ ${shapeDrift} entity type(s) report no auto_merged key — the sweep summary shape changed`)
        console.error('  benign chain-collapse and a systemic failure are no longer distinguishable.')
        FAILED = true
      }

      if (blocking === 0 && shapeDrift === 0 && types >= 2) {
        console.log(`✓ dedup sweep: ${types} types, no blocking merge errors (run ${ageH}h old)`)
      }

      // Advisory: a merge core guard refusing an already-collapsed chain sits
      // beside a successful merge and is expected under concurrency.
      if (benign > 0) {
        console.warn(
          `⚠ ${benign} benign merge error(s) — a guard refused an already-merged pair while the ` +
            'same type merged successfully. Expected; printed so it stays visible.',
        )
      }

      // Staleness GATES, and the 2026-10-17 incident is why it is not a warning.
      //
      // A sweep that FAILS writes no results summary at all -- `dedup_truth_sweep`
      // was cancelled by a statement timeout at 05:50 that morning during a
      // Supabase degradation -- so this probe silently falls back to the newest
      // run that DOES carry one and every count above then describes that older
      // run. Absence of evidence read as evidence: on 2026-10-17 the gate
      // hard-failed on 30h-old counts naming a merge defect that had already been
      // repaired the previous evening, and because the old warn threshold was 36h
      // it did not even mention that the numbers were a day and a half stale. It
      // would have stayed red until a sweep happened to succeed.
      //
      // The cadence is `50 5 * * *`, so >26h means a nightly run did not complete.
      // That is the actionable fact -- the sweep is not finishing -- and it is
      // true whether or not the last completed run found anything. Gate on the
      // sweep COMPLETING, not only on what the last completed one said.
      if (ageH > 26) {
        console.error(
          `✗ the newest dedup sweep summary is ${ageH}h old — a nightly sweep did not complete`,
        )
        console.error('  A failed sweep writes NO summary, so every count above is from an older')
        console.error('  run and describes the past. Check cron.job_run_details for dedup_truth_sweep')
        console.error('  (a statement timeout leaves status=failed and no summary row).')
        FAILED = true
      }
    }
  }
}

// ---------------------------------------------------------------------------
// §  The admin review queue serves page 1 of an unfiltered request from a
//    snapshot (2026-10-15, 99991792224392)
// ---------------------------------------------------------------------------
// The counts cache above fixed the TOTALS. The row list was still a 41-branch
// union sorted to take 50: measured 3,009ms for scope=all and two calls over
// the 8s timeout in one session. admin_review_queue_top holds the page-1
// ordering; measured after, all=95ms and decisions=37ms, with the items array
// byte-identical to the live path on all five scopes.
//
// THIS SECTION ALSO WATCHES THE RELOCATED CANARY, which is the part worth
// knowing. e2e/admin-inbox-renders.spec.ts used to rely on the landing request
// executing every registered view, so a plan-time UNION type mismatch surfaced
// there (one once took the page down for six weeks). Serving page 1 from a
// snapshot moves that signal off the user request and into
// refresh_admin_review_queue_top, which builds the SAME full-projection union.
// So a stale snapshot here is not only "the ordering is old" -- it is also
// "the union may no longer plan and nothing else is looking".
{
  const res = await fetch(`${BASE}/rest/v1/rpc/admin_review_top_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (res.status === 404) {
    // Same deploy-window allowance as the counts cache above: the nightly run
    // checks out `main` and calls the LIVE backend.
    console.warn('⚠ admin_review_top_signals() not deployed yet (migration 99991792224392?) — skipping')
  } else if (!res.ok) {
    console.error(`✗ admin_review_top_signals() returned HTTP ${res.status} — measured nothing`)
    FAILED = true
  } else {
    const sig = await res.json()
    if (sig?.probe_ok !== true) {
      console.error('✗ admin_review_top_signals() probe_ok is not true — measured nothing')
      FAILED = true
    } else {
      // DENOMINATOR FIRST, for the same reason as every other block here: an
      // empty snapshot, a revoked grant and a healthy one all report 0 stale.
      const rows = Number(sig.rows ?? 0)
      const combos = Number(sig.combos ?? 0)
      const depth = Number(sig.depth ?? 0)
      console.log(`  review queue page-1 snapshot: ${rows} rows / ${combos} of 15 (scope,sort) combinations / depth ${depth}`)
      if (rows <= 0) {
        console.error(
          '✗ admin_review_queue_top is EMPTY, so every unfiltered /admin request falls back to ' +
            'the 41-branch union — silently, because the read path just takes the slow branch. ' +
            'That is the 3-12s latency and the `Critical paths` flake returning with nothing ' +
            'saying so. Run select public.refresh_admin_review_queue_top();',
        )
        FAILED = true
      } else if (Number(sig.refresh_cron_active ?? 0) !== 1) {
        console.error(
          '✗ the admin_review_queue_top_refresh cron is absent or inactive, so the snapshot is ' +
            'frozen AND the relocated UNION type-mismatch canary is no longer firing. An ' +
            "action->>'type'='rpc' row carries no command the reconciler can reschedule from, so " +
            're-enabling the registry row alone leaves it on-but-unscheduled.',
        )
        FAILED = true
      } else {
        // Staleness here is NOT the counts-cache failure mode. The item payload
        // is read live on every request, so a stale snapshot cannot publish a
        // stale title -- what goes wrong is the ORDERING ages, and rows decided
        // since the refresh drop out, so page 1 quietly shrinks below 50.
        const age = Number(sig.age_seconds ?? 0)
        if (age > ADMIN_REFRESH_MAX_AGE_S) {
          console.error(
            `✗ the page-1 snapshot is ${Math.round(age / 60)} minutes old against a 3-hourly cron. ` +
              'Either the refresh is failing — check cron.job_run_details for ' +
              'admin_review_queue_top_refresh — or the union it builds no longer plans, which is ' +
              'the type mismatch this job exists to catch. Read the job output before assuming ' +
              'the former: a refresher that cannot build its union fails exactly like a dead cron.',
          )
          FAILED = true
        } else {
          console.log(`✓ review queue page-1 snapshot fresh (${age}s old), refresher scheduled`)
          if (combos < 15) {
            // NOT a failure. A scope with no matching rows produces no snapshot
            // entry, the read path's EXISTS check misses, and that request falls
            // through to the live path — which returns the same empty list
            // quickly, because the filter matches nothing. Worth printing so a
            // combination disappearing for a worse reason is visible.
            console.warn(
              `⚠ only ${combos} of 15 (scope,sort) combinations are cached — expected when a ` +
                'scope legitimately has no rows; those requests take the live path.',
            )
          }
          if (age > 600) {
            console.warn(
              `⚠ page-1 snapshot is ${Math.round(age / 60)} min old — more than a few missed */2 ` +
                'ticks, but inside the gate.',
            )
          }
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// §  Transit timetable facts (city_transit_service, 99991792699660)
// ---------------------------------------------------------------------------
// Written by .github/workflows/transit-gtfs-weekly.yml, which is OUTSIDE
// admin_automations — run tracking cannot see it, so this is the only thing
// that notices it stopped. Two different failures:
//  * EXPIRED feed: the reader refuses it, so the Late night panel silently
//    vanishes. Hard fail — it happens every December if the rollover breaks.
//  * STALE fetch (>14 days = two missed weekly runs) or a non-ok parse: the
//    last good timetable keeps serving, so it only warns.
{
  const res = await fetch(
    `${BASE}/rest/v1/transit_feeds?select=feed_key,parse_status,parse_note,feed_end_date,fetched_at`,
    { headers },
  )
  if (res.status === 404) {
    console.warn('⚠ transit_feeds not deployed yet (migration 99991792699660?) — skipping')
  } else if (!res.ok) {
    console.error(`✗ transit_feeds returned HTTP ${res.status} — measured nothing`)
    FAILED = true
  } else {
    const feeds = await res.json()
    const today = new Date().toISOString().slice(0, 10)
    console.log(`  transit feeds: ${feeds.length}`)
    for (const f of feeds) {
      const ageDays = f.fetched_at ? (Date.now() - Date.parse(f.fetched_at)) / 86400000 : Infinity
      if (f.feed_end_date && f.feed_end_date < today) {
        console.error(
          `✗ transit feed ${f.feed_key} expired ${f.feed_end_date}: every city on it shows no Late ` +
            'night panel. Check the December rollover in transit-gtfs-weekly.yml.',
        )
        FAILED = true
      } else if (f.parse_status !== 'ok' || ageDays > 14) {
        console.warn(
          `⚠ transit feed ${f.feed_key}: status ${f.parse_status}, last fetch ` +
            `${Number.isFinite(ageDays) ? Math.round(ageDays) + 'd' : 'never'} ago` +
            (f.parse_note ? ` (${f.parse_note})` : '') +
            ' — the last good timetable is still serving',
        )
      } else {
        console.log(`✓ transit feed ${f.feed_key} fresh (${Math.round(ageDays)}d), valid until ${f.feed_end_date}`)
      }
    }
  }
}

// ---------------------------------------------------------------------------
// §  Shared bikes & e-scooters snapshot (shared_mobility_snapshot, 99991792696992)
// ---------------------------------------------------------------------------
// Refreshed */5 by shared_mobility_refresh. The UI hides counts older than 20 min,
// so a dead refresher does not publish stale numbers — it silently removes the
// feature. That silence is what this section exists to break. The vehicle count is
// the denominator: an empty snapshot and a fresh one both have a recent timestamp.
{
  const res = await fetch(
    `${BASE}/rest/v1/shared_mobility_snapshot?select=region,vehicles,generated_at`,
    { headers },
  )
  if (res.status === 404) {
    console.warn('⚠ shared_mobility_snapshot not deployed yet (migration 99991792696992?) — skipping')
  } else if (!res.ok) {
    console.error(`✗ shared_mobility_snapshot returned HTTP ${res.status} — measured nothing`)
    FAILED = true
  } else {
    const [snap] = await res.json()
    const ageMin = snap?.generated_at ? (Date.now() - Date.parse(snap.generated_at)) / 60000 : Infinity
    if (!snap) {
      console.error('✗ shared_mobility_snapshot has no row — the shared_mobility_refresh cron has never succeeded')
      FAILED = true
    } else if (ageMin > 120) {
      console.error(
        `✗ shared mobility snapshot is ${Math.round(ageMin)} min old against a */5 cron — venue pages ` +
          'and the map overlay show nothing. Check admin_automations.shared_mobility_refresh (auto-paused?).',
      )
      FAILED = true
    } else {
      if (ageMin > 20) console.warn(`⚠ shared mobility snapshot ${Math.round(ageMin)} min old — UI hides counts past 20 min`)
      console.log(`✓ shared mobility snapshot: ${snap.vehicles} vehicles, ${Math.round(ageMin)} min old`)
    }
  }
}

// § News text decoding (2026-10-24). Every news fetcher used to force a
// UTF-8 decode, so queer.de's ISO-8859-1 feed was stored with U+FFFD where
// every umlaut belonged ("B\uFFFDhne") — 126 articles in ten days, and nothing
// noticed. Fetchers now honour the declared charset (_shared/decode-charset.ts);
// a NEW article carrying U+FFFD means a fetcher regressed or a new source
// declares nothing and is not UTF-8. The stored backlog only warns: it is
// repaired by news-fulltext-backfill {"mode":"repair_encoding"}.
{
  const FFFD = encodeURIComponent('\uFFFD')
  const since = new Date(Date.now() - 3 * 86400_000).toISOString()
  const probe = async (extra) => {
    const r = await fetch(
      // A bounded fetch, not count=exact: an exact count over a LIKE on the
      // whole table measured as an HTTP 500 (statement timeout).
      `${BASE}/rest/v1/news_articles?select=id&limit=200&or=(title.like.*${FFFD}*,excerpt.like.*${FFFD}*)${extra}`,
      { headers },
    )
    if (!r.ok) return null
    return (await r.json()).length
  }
  const recent = await probe(`&created_at=gte.${encodeURIComponent(since)}`)
  const total = await probe('')
  if (recent === null || total === null || Number.isNaN(recent) || Number.isNaN(total)) {
    console.error('✗ news decoding probe failed — measured nothing')
    FAILED = true
  } else if (recent > 0) {
    console.error(
      `✗ ${recent} news article(s) ingested in the last 3 days carry U+FFFD in title/excerpt — a feed is being ` +
        'decoded with the wrong charset. Check _shared/decode-charset.ts adoption, then run ' +
        'news-fulltext-backfill {"mode":"repair_encoding"}.',
    )
    FAILED = true
  } else {
    if (total > 0) console.warn(`⚠ ${total >= 200 ? '200+' : total} older news article(s) still carry U+FFFD — run news-fulltext-backfill {"mode":"repair_encoding"}`)
    console.log('✓ news decoding: no U+FFFD in articles ingested in the last 3 days')
  }
}

// ---------------------------------------------------------------------------
// §  City name twins (city_name_twin_signals, 99991795161280)
// ---------------------------------------------------------------------------
// Live same-country cities where one row's name is the other's name_local —
// the shape of Gent/Ghent, Kolmar/Colmar, La Habana/Havana. 22 were reviewed
// and are NOT duplicates (districts, municipalities, different places), so
// this warns only when the count rises above that baseline.
{
  const BASELINE = 22
  const res = await fetch(`${BASE}/rest/v1/rpc/city_name_twin_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (res.status === 404) {
    console.warn('⚠ city_name_twin_signals not deployed yet (migration 99991795161280?) — skipping')
  } else if (!res.ok) {
    console.error(`✗ city_name_twin_signals returned HTTP ${res.status} — measured nothing`)
    FAILED = true
  } else {
    const sig = await res.json()
    if (sig?.probe_ok !== true || !(sig.live_cities > 0)) {
      console.error(`✗ city_name_twin_signals probe not ok: ${JSON.stringify(sig)}`)
      FAILED = true
    } else if (sig.colliding_aliases > 0) {
      console.error(
        `✗ ${sig.colliding_aliases} city alias(es) name a different live city in the same country — ` +
          'trg_city_alias_reject_collision is missing or bypassed',
      )
      FAILED = true
    } else if (sig.pairs > BASELINE) {
      console.warn(
        `⚠ ${sig.pairs} city name twins (baseline ${BASELINE}) — a city was likely created under a second ` +
          `spelling. Review and merge_cities() the new ones: ${(sig.sample || []).join('; ')}`,
      )
    } else {
      console.log(`✓ city name twins: ${sig.pairs} (baseline ${BASELINE}) over ${sig.live_cities} live cities`)
    }
  }
}

// Spots spine (P0 of docs/superpowers/specs/2026-11-22-spots-unification-design.md).
// spots_drift_check() runs nightly at 04:45 and logs one row. The spine is only trustworthy
// while that row is recent AND zero: a stale row means the cron stopped, which reads exactly
// like a clean spine if only drift_count is checked.
{
  const res = await fetch(
    `${BASE}/rest/v1/spots_drift_log?select=run_at,drift_count,detail&order=run_at.desc&limit=1`,
    { headers },
  )
  if (res.status === 404) {
    console.warn('⚠ spots_drift_log not deployed yet (migration 99991795350279?) — skipping')
  } else if (!res.ok) {
    console.error(`✗ spots_drift_log → HTTP ${res.status} — measured nothing`)
    FAILED = true
  } else {
    const [row] = await res.json()
    const ageH = row ? (Date.now() - new Date(row.run_at).getTime()) / 3_600_000 : Infinity
    if (!row) {
      console.error('✗ spots_drift_log is empty — the drift check has never run')
      FAILED = true
    } else if (ageH > 48) {
      console.error(`✗ spots drift check last ran ${ageH.toFixed(0)}h ago — cron spots_drift_check stopped`)
      FAILED = true
    } else if (row.drift_count > 0) {
      console.error(`✗ spots spine drift ${row.drift_count}: ${JSON.stringify(row.detail)} — a writer bypassed trg_spots_sync`)
      FAILED = true
    } else {
      console.log(`✓ spots spine: drift 0 (checked ${ageH.toFixed(1)}h ago)`)
    }
  }
}

// Spots P2 fold (99991795359711). cron spots_fold books success every 5 min whether or not it
// folds anything, so its run status cannot tell "waiting for the gate" from "stalled". Once the
// gate is open, the newest spot_fold_audit row must be recent until the venue-only orgs are down
// to the ~1.5k that are not pure shadows (103,458 before the fold, 102,008 foldable).
{
  const SHADOWS_DONE_BELOW = 5000
  const gate = await fetch(`${BASE}/rest/v1/rpc/spots_fold_gate_open`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (gate.status === 404) {
    console.warn('⚠ spots_fold_gate_open not deployed yet (migration 99991795359711?) — skipping')
  } else if (!gate.ok) {
    console.error(`✗ spots_fold_gate_open → HTTP ${gate.status} — measured nothing`)
    FAILED = true
  } else if ((await gate.json()) !== true) {
    console.log('✓ spots fold: gate closed (waiting for seven clean drift nights)')
  } else {
    const left = await fetch(
      `${BASE}/rest/v1/organizations?select=id&roles=eq.%7Bvenue%7D&duplicate_of_id=is.null&limit=1`,
      { headers: { ...headers, Prefer: 'count=exact' } },
    )
    const remaining = Number(left.headers.get('content-range')?.split('/')[1])
    const lastRows = await getOrReport('spot_fold_audit?select=folded_at&order=folded_at.desc&limit=1', 'spot_fold_audit')
    const last = lastRows?.[0]
    const ageH = last ? (Date.now() - new Date(last.folded_at).getTime()) / 3_600_000 : Infinity
    if (lastRows === null) {
      // reported by getOrReport; without the audit read "stalled" cannot be judged
    } else if (!left.ok || !Number.isFinite(remaining)) {
      console.error(`✗ could not count venue-only organisations (HTTP ${left.status}) — measured nothing`)
      FAILED = true
    } else if (remaining < SHADOWS_DONE_BELOW) {
      console.log(`✓ spots fold: done (${remaining} venue-only orgs left, not pure shadows)`)
    } else if (ageH > 2) {
      console.error(
        `✗ spots fold stalled: gate open, ${remaining} venue-only orgs left, last fold ` +
          `${last ? ageH.toFixed(1) + 'h ago' : 'never'} — cron spots_fold runs but folds nothing`,
      )
      FAILED = true
    } else {
      console.log(`✓ spots fold: running (${remaining} venue-only orgs left, last fold ${ageH.toFixed(1)}h ago)`)
    }
  }
}

// § Observances: linker coverage, review backlog, and the anon gate
//
//     observance_signals() (99991795360438) reports coverage before verdicts. The
//     gated invariant is tested AS ANON over REST, because the RPC runs as its owner
//     and bypasses RLS — it cannot see what an anonymous reader sees. The publishable
//     key is the one already hardcoded in src/integrations/supabase/client.ts.
{
  const OBS_ANON_KEY =
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InhxZWFjcGFrYWRxZnhqeGpjZXdjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTI0Mzk1MDQsImV4cCI6MjA2ODAxNTUwNH0.o38QZPRBDyi52MWrMHT2qMvByx1z_u_Ox_r5rmRBxK8'
  const res = await fetch(`${BASE}/rest/v1/rpc/observance_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (res.status === 404) {
    console.warn('⚠ observance_signals → HTTP 404 — observance sentinel NOT DEPLOYED (migration 99991795360438). Absence of a check, not absence of defects.')
  } else if (!res.ok) {
    console.error(`✗ observance_signals → HTTP ${res.status} — the gate could not run. ${(await res.text()).slice(0, 200)}`)
    FAILED = true
  } else {
    const ob = (await res.json()) ?? {}
    if (ob.probe_ok !== true) {
      console.error('✗ observance_signals did not report probe_ok — the probe is broken')
      FAILED = true
    } else if (Number(ob.observances_published ?? 0) < 1 || Number(ob.links_linked ?? 0) < 1) {
      console.error(`✗ observance_signals sees ${ob.observances_published ?? 0} published observances and ${ob.links_linked ?? 0} links — it is measuring nothing, not passing`)
      FAILED = true
    } else {
      console.log(`✓ observances: ${ob.observances_published} published, ${ob.links_linked} linked, ${ob.links_review} in review, ${ob.links_rejected} rejected`)
      const oldestH = Number(ob.oldest_review_hours ?? 0)
      if (oldestH > 24 * 14) {
        console.warn(`⚠ oldest open observance review row is ${Math.round(oldestH / 24)} days old — /admin/inbox?queue=observance-review`)
      }
      for (const u of Array.isArray(ob.upcoming) ? ob.upcoming : []) {
        if (Number(u.linked_upcoming ?? 0) < 5) {
          console.warn(`⚠ ${u.slug} starts ${u.starts} with only ${u.linked_upcoming} linked event(s) in its window`)
        }
      }
    }

    // Anon gate: no linked safety-gated event may come back to an anonymous read.
    // Positive control first — the same read without the gate filter must return
    // rows, or a zero below means "anon can read nothing", not "nothing leaks".
    const anonHeaders = { apikey: OBS_ANON_KEY, Authorization: `Bearer ${OBS_ANON_KEY}`, Prefer: 'count=exact', Range: '0-0' }
    const countOf = async (q) => {
      const r = await fetch(`${BASE}/rest/v1/event_observances?${q}`, { headers: anonHeaders })
      if (!r.ok) return { err: `HTTP ${r.status} ${(await r.text()).slice(0, 160)}` }
      const m = /\/(\d+)$/.exec(r.headers.get('content-range') ?? '')
      return m ? { n: Number(m[1]) } : { err: 'no content-range' }
    }
    const all = await countOf('select=event_id,events!inner(id)&status=eq.linked')
    const leak = await countOf('select=event_id,events!inner(safety_gated)&status=eq.linked&events.safety_gated=is.true')
    if (all.err || leak.err) {
      console.error(`✗ anon observance read failed — the gate could not run: ${all.err ?? leak.err}`)
      FAILED = true
    } else if (all.n < 1) {
      console.error('✗ anon sees 0 linked observance events — the positive control failed, so the leak check measures nothing')
      FAILED = true
    } else if (leak.n > 0) {
      console.error(`✗ ${leak.n} safety-gated event(s) linked to an observance are visible to ANON — outing exposure`)
      FAILED = true
    } else {
      console.log(`✓ observances: 0 gated events visible to anon (control: anon sees ${all.n} linked; ${ob.gated_linked ?? '?'} gated rows exist)`)
    }
  }
}

// Entity tags from structured fields (99991798051538). The tagging trigger maps
// hand-read field values (venue category/amenities/accessibility, event_type,
// organization roles) to glossary tags; entity_tag_field_backfill drains rows
// written before the map. Denominators first: zero pending over an empty map,
// or a trigger that no longer reads the map, is a check that measured nothing.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/entity_tag_coverage_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (res.status === 404) {
    console.warn('⚠ entity_tag_coverage_signals → HTTP 404 — entity tag sentinel NOT DEPLOYED (migration 99991798051538). This is absence of a check, not absence of defects.')
  } else if (!res.ok) {
    const detail = (await res.text()).slice(0, 200)
    console.error(`✗ entity_tag_coverage_signals → HTTP ${res.status} — the gate could not run. ${detail}`)
    FAILED = true
  } else {
    const s = (await res.json()) ?? {}
    if (s.probe_ok !== true) {
      console.error('✗ entity_tag_coverage_signals did not report probe_ok — the probe is broken')
      FAILED = true
    } else if (Number(s.map_rows ?? 0) < 60) {
      console.error(`✗ entity_tag_field_map has ${s.map_rows ?? 0} enabled rows — structured tagging is measuring nothing`)
      FAILED = true
    } else if (s.trigger_reads_map !== true) {
      console.error('✗ entity_tags_before_write no longer reads entity_tag_field_map — a CREATE OR REPLACE dropped the patch')
      FAILED = true
    } else if (Number(s.map_unsafe_rows ?? 0) > 0) {
      console.error(`✗ ${s.map_unsafe_rows} enabled field map row(s) point at an adult, sensitive or inactive tag`)
      FAILED = true
    } else {
      const run = s.last_run ?? {}
      const pending = run.pending ?? {}
      const ageH = s.last_run_at ? (Date.now() - Date.parse(s.last_run_at)) / 3.6e6 : null
      if (ageH === null || ageH > 2) {
        console.warn(`⚠ entity_tag_field_backfill last ran ${ageH === null ? 'never' : `${ageH.toFixed(1)}h ago`} — check the cron`)
      }
      if (Number(run.failed ?? 0) > 0 || Number(run.still_missing ?? 0) > 0) {
        console.warn(`⚠ entity tag backfill: ${run.failed ?? 0} failed / ${run.still_missing ?? 0} still missing in the last batch`)
      }
      console.log(`✓ entity tags: ${s.map_rows} field mappings, last run pending ${JSON.stringify(pending)}, ${s.review_open ?? 0} linker proposals open`)
    }
  }
}

// Kink & feature filters (99991795359027 / 99991795361199). The filters read the
// `tags` arrays while tag pages read unified_tag_assignments; a trigger keeps the
// two in step for registry tags, and venue amenities (darkroom, steam room, …)
// are mirrored into `tags`. Any disagreement means a filter and its tag page
// list different rows. Coverage first: zero disagreements over an empty
// registry is a check that measured nothing.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/kink_filter_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (res.status === 404) {
    console.warn('⚠ kink_filter_signals → HTTP 404 — kink filter sentinel NOT DEPLOYED (migration 99991795361199). This is absence of a check, not absence of defects.')
  } else if (!res.ok) {
    const detail = (await res.text()).slice(0, 200)
    console.error(`✗ kink_filter_signals → HTTP ${res.status} — the gate could not run. ${detail}`)
    FAILED = true
  } else {
    const k = (await res.json()) ?? {}
    if (k.probe_ok !== true) {
      console.error('✗ kink_filter_signals did not report probe_ok — the probe is broken')
      FAILED = true
    } else if (Number(k.registry_rows ?? 0) < 15) {
      console.error(`✗ kink filter registry has ${k.registry_rows ?? 0} rows — the filters are measuring nothing`)
      FAILED = true
    } else {
      const broken = Number(k.broken_registry_rows ?? 0)
      const evDis = Number(k.event_array_without_assignment ?? 0)
      const veDis = Number(k.venue_array_without_assignment ?? 0)
      const unmirrored = Number(k.amenity_unmirrored ?? 0)
      if (broken > 0) {
        console.error(`✗ ${broken} kink filter term(s) point at a merged or inactive tag — their chip shows nothing`)
        FAILED = true
      }
      if (evDis + veDis > 0) {
        console.error(`✗ kink tags: ${evDis} event / ${veDis} venue array entries without a tag assignment — the filter and the tag page disagree`)
        FAILED = true
      }
      if (unmirrored > 0) {
        console.error(`✗ ${unmirrored} venue(s) carry a mapped amenity (darkroom, steam room, …) without the tag — zzzzzzzz_kink_amenity_tags is not firing`)
        FAILED = true
      }
      if (broken + evDis + veDis + unmirrored === 0) {
        console.log(`✓ kink filters: ${k.registry_rows} terms, tags in sync, ${k.open_review_rows ?? 0} venue proposals open`)
      }
    }
  }
}


// Podcast fetching can succeed while description cleanup silently stops.
// Check both the stale queue and the incident maintained by the 15-minute SQL
// sentinel. A failed read is a failed check, never an empty/healthy queue.
{
  try {
    const cutoff = new Date(Date.now() - 30 * 60_000).toISOString()
    const stale = await get('news_articles?media_type=eq.podcast&podcast_text_version=eq.0&podcast_text_pending_since=lt.' + cutoff + '&select=id&limit=1')
    const transcripts = await get('news_articles?media_type=eq.podcast&podcast_transcript_checked_at=is.null&created_at=lt.' + cutoff + '&select=id&limit=1')
    const alerts = await get('pipeline_health_alerts?subject=eq.podcast_text_cleanup&resolved_at=is.null&select=detail&limit=1')
    if (stale.length || transcripts.length || alerts.length) {
      console.error('✗ Podcast text cleanup or transcript discovery is stalled or disabled: ' + JSON.stringify(alerts[0]?.detail ?? { stale_episode: stale[0]?.id, unchecked_transcript_episode: transcripts[0]?.id }))
      FAILED = true
    } else {
      console.log('✓ Podcast text cleanup: no stale episodes or open incidents')
    }
  } catch (error) {
    console.error('✗ Could not verify podcast text cleanup: ' + (error?.message ?? error))
    FAILED = true
  }
}

// § Review autonomy (99991796064704 + follow-ups). The machine decides most review
// cases. It can die silently: an unscheduled cron, a disabled row, or a function
// that errors every run all read like "nothing left to decide". Fail when the
// machine is off or broken; warn when it wrote nothing in 24h while cases remain.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/review_autonomy_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (res.status === 404) {
    console.warn('⚠ review_autonomy_signals not deployed yet (migration 99991796065845)')
  } else if (!res.ok) {
    console.error(`✗ review_autonomy_signals → HTTP ${res.status} ${(await res.text()).slice(0, 200)}`)
    FAILED = true
  } else {
    const ra = (await res.json()) ?? {}
    const jobs = ra.jobs ?? {}
    const expected = ['review_autonomy', 'review_autonomy_venues', 'review_autonomy_event_description']
    const dead = expected.filter((j) => jobs[j] !== true)
    const failed = Object.entries(ra.failed_runs_24h ?? {}).filter(([, n]) => Number(n) >= 3)
    if (ra.probe_ok !== true) {
      console.error('✗ review_autonomy_signals did not report probe_ok')
      FAILED = true
    } else if (ra.enabled !== true) {
      console.error('✗ Review autonomy is disabled (admin_automations.review_autonomy) — every case falls to a human')
      FAILED = true
    } else if (dead.length) {
      console.error(`✗ Review autonomy cron missing or inactive: ${dead.join(', ')}`)
      FAILED = true
    } else if (failed.length) {
      console.error(`✗ Review autonomy runs failing (≥3 in 24h): ${failed.map(([j, n]) => `${j}=${n}`).join(', ')}`)
      FAILED = true
    } else if (Number(ra.machine_writes_24h ?? 0) === 0 && Number(ra.active_cases ?? 0) > 1000) {
      console.warn(`⚠ Review autonomy wrote nothing in 24h while ${ra.active_cases} cases are active — check the arms still match their sources`)
    } else {
      console.log(`✓ Review autonomy: ${ra.machine_writes_24h} machine decisions in 24h, ${ra.active_cases} active cases ${JSON.stringify(ra.machine_writes_by_arm_24h ?? {})}`)
    }
  }
}

// ── Data invariants (automation quality A) ─────────────────────────
{
  const res = await fetch(`${BASE}/rest/v1/rpc/data_invariant_signals`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}',
  })
  if (res.status === 404) {
    console.warn('⚠ data_invariant_signals not deployed yet (migration pending)')
  } else if (!res.ok) {
    console.error(`✗ data_invariant_signals HTTP ${res.status}`); FAILED = true
  } else {
    const s = await res.json()
    if (!s?.probe_ok || !s.checks) { console.error('✗ data invariants probe empty'); FAILED = true }
    else if (!s.last_run_at || Date.now() - Date.parse(s.last_run_at) > 36 * 3600e3) {
      console.error(`✗ data invariants have not run since ${s.last_run_at}`); FAILED = true
    } else {
      for (const [slug, r] of Object.entries(s.results ?? {})) {
        if (r.examined == null || r.examined === 0) { console.error(`✗ invariant ${slug} examined ${r.examined ?? 'no'} rows (no live run)`); FAILED = true }
        else if (r.violations > r.baseline) { console.error(`✗ invariant ${slug}: ${r.violations} > baseline ${r.baseline}`); FAILED = true }
        else console.log(`✓ invariant ${slug}: ${r.violations} (baseline ${r.baseline}, repaired ${r.repaired})`)
      }
    }
  }
}

// ── Rule accuracy (automation quality B) ───────────────────────────
{
  const res = await fetch(`${BASE}/rest/v1/rpc/rule_accuracy_signals`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}',
  });
  if (res.status === 404) console.warn('⚠ rule_accuracy_signals not deployed yet (migration pending)');
  else if (!res.ok) { console.error(`✗ rule_accuracy_signals HTTP ${res.status}`); FAILED = true; }
  else {
    const s = await res.json();
    if (!s?.probe_ok || !s.rules) { console.error('✗ rule accuracy probe empty'); FAILED = true; }
    else if (!s.last_check_at || Date.now() - Date.parse(s.last_check_at) > 36 * 3600e3) {
      console.error(`✗ rule accuracy has not checked since ${s.last_check_at}`); FAILED = true;
    } else if (s.paused_still_writing > 0) {
      console.error(`✗ ${s.paused_still_writing} repairs from paused rules`); FAILED = true;
    } else {
      if (s.paused.length) console.warn(`⚠ paused rules: ${s.paused.join(', ')}`);
      console.log(`✓ rule accuracy: ${s.rules} rules, ${s.pending_person} spot-checks waiting`);
    }
  }
}

// ── Privacy retention (nightly purge, 99991796691347) ───────────────
// run_privacy_retention_purge() runs at 04:20 as ONE transaction, so a single
// failing step rolls back every deletion that night while the cron still
// reads as "ran". What proves it worked is the oldest row still held per rule
// (scripts/lib/privacy-retention.mjs).
{
  const res = await fetch(`${BASE}/rest/v1/rpc/privacy_retention_signals`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}',
  });
  if (!res.ok) { console.error(`✗ privacy_retention_signals HTTP ${res.status} — the retention check could not run`); FAILED = true; }
  else {
    const problems = privacyRetentionProblems(await res.json());
    for (const p of problems) console.error(`✗ privacy retention: ${p} — the nightly purge is not working`);
    if (problems.length) FAILED = true;
    else console.log('✓ privacy retention: nothing kept past its rule');
  }
}

// ── Replication slots and search-trigger scope (99991796977641) ─────
// Retained WAL per replication slot (max_slot_wal_keep_size is 3 GB; past it
// the slot is invalidated) and, for every value-scoped search trigger, any
// column the live indexer reads that the trigger does not compare. Rules in
// scripts/lib/db-load-signals.mjs. A 404 means the migration is not applied
// yet; it warns rather than fails because this runs from main against the
// live database. Any other non-200 fails: a broken probe is not a clean one.
for (const [rpc, check] of [
  ['replication_slot_signals', replicationSlotProblems],
  ['search_trigger_scope_signals', searchTriggerScopeProblems],
]) {
  const res = await fetch(`${BASE}/rest/v1/rpc/${rpc}`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}',
  });
  if (res.status === 404) {
    console.warn(`⚠ ${rpc} → HTTP 404 — sentinel not deployed (migration 99991796977641). This is absence of a check, not absence of problems.`);
    continue;
  }
  if (!res.ok) {
    console.error(`✗ ${rpc} → HTTP ${res.status} — the check could not run`);
    FAILED = true;
    continue;
  }
  const { errors, warnings } = check(await res.json());
  for (const w of warnings) console.warn(`⚠ ${rpc}: ${w}`);
  for (const e of errors) console.error(`✗ ${rpc}: ${e}`);
  if (errors.length) FAILED = true;
  else console.log(`✓ ${rpc}: ok`);
}

// ── Job runtime (99991797004762) ────────────────────────────────────
// Automations carrying action.job are run by the job-runner edge function
// instead of pg_cron -> pg_net. Per-job failures already reach auto-pause via
// the run row; this checks the runtime itself is draining. 404 = migration not
// applied yet (this runs from main against the live database), so it warns.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/job_runtime_signals`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}',
  });
  if (res.status === 404) {
    console.warn('⚠ job_runtime_signals → HTTP 404 — sentinel not deployed (migration 99991797004762). This is absence of a check, not absence of problems.');
  } else if (!res.ok) {
    console.error(`✗ job_runtime_signals → HTTP ${res.status} — the check could not run`);
    FAILED = true;
  } else {
    const { errors, warnings } = jobRuntimeProblems(await res.json());
    for (const w of warnings) console.warn(`⚠ job runtime: ${w}`);
    for (const e of errors) console.error(`✗ job runtime: ${e}`);
    if (errors.length) FAILED = true;
    else console.log('✓ job runtime: draining');
  }
}

// ── City recomputes (99991797065203 window, 99991797085474 gaps) ─────────────────
// city_completeness_recompute / city_trust_recompute run every 2h over a moving window. Both
// failed every night 2026-12-05..12 and trust auto-paused, unseen. This checks they are
// enabled and recent, that their bodies keep the visit stamp and the always-on self-closing
// trust arms, that the scope drains, and that no ghost city with content is left waiting.
// 404 = migration not applied yet (this runs from main against the live database).
{
  console.log('')
  console.log('City recomputes')
  const res = await fetch(`${BASE}/rest/v1/rpc/city_recompute_signals`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}',
  })
  if (res.status === 404) {
    console.warn('⚠ city_recompute_signals → HTTP 404 — sentinel not deployed (migration 99991797085474). This is absence of a check, not absence of problems.')
  } else if (!res.ok) {
    console.error(`✗ city_recompute_signals → HTTP ${res.status} — the check could not run`)
    FAILED = true
  } else {
    const sig = await res.json()
    for (const [slug, j] of Object.entries(sig?.jobs ?? {})) {
      console.log(
        `  ${slug}: last success ${j.last_success_at ?? 'never'}, examined ${j.examined_now ?? '?'}` +
          ` (24h earlier ${j.examined_24h_before ?? 'n/a'}), batch ${j.last_batch ?? '?'}` +
          (j.last_armed != null ? `, armed ${j.last_armed}` : ''),
      )
    }
    const { errors, warnings } = cityRecomputeProblems(sig)
    for (const w of warnings) console.warn(`⚠ city recomputes: ${w}`)
    for (const e of errors) console.error(`✗ city recomputes: ${e}`)
    if (errors.length) FAILED = true
    else console.log('✓ city recomputes: running, draining, no ghost city left waiting')
  }
}

// ── i18n lost updates (99991797071187) ───────────────────────────────
// Machine translations are merged into *_i18n in one SQL statement. A write that
// adds one key and drops another means a writer went back to read-modify-write and
// is erasing other locales. Zero-invariant; the rate itself is printed, not gated.
// 404 = migration not applied yet (this runs from main against the live database).
{
  console.log('')
  console.log('i18n writes')
  const res = await fetch(`${BASE}/rest/v1/rpc/i18n_write_signals`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}',
  })
  if (res.status === 404) {
    console.warn('⚠ i18n_write_signals → HTTP 404 — sentinel not deployed (migration 99991797071187). This is absence of a check, not absence of problems.')
  } else if (!res.ok) {
    console.error(`✗ i18n_write_signals → HTTP ${res.status} — the check could not run`)
    FAILED = true
  } else {
    const sig = await res.json()
    for (const c of Array.isArray(sig?.by_column) ? sig.by_column : []) {
      console.log(`  ${c.column}: ${c.writes} write(s) over ${c.rows_written} row(s), ${c.add_and_drop} lost-update(s)`)
    }
    const { errors, warnings } = i18nWriteProblems(sig)
    for (const w of warnings) console.warn(`⚠ i18n writes: ${w}`)
    for (const e of errors) console.error(`✗ i18n writes: ${e}`)
    if (errors.length) FAILED = true
    else console.log(`✓ i18n writes: ${Number(sig?.writes ?? 0)} in ${sig?.window_hours ?? 6}h, none lost another locale`)
  }
}

// Registry rows that are enabled and scheduled but have no cron job run NOTHING
// while reading as enabled. That is how the paused `rpc` rows with no stored
// command stayed dead in December 2026 (99991797618784).
unscheduledAutomations: {
  const res = await fetch(`${BASE}/rest/v1/rpc/automation_unscheduled`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}',
  })
  if (res.status === 404) {
    console.warn('⚠ automation_unscheduled → HTTP 404 — not deployed (migration 99991797618784)')
    break unscheduledAutomations
  }
  if (!res.ok) {
    console.error(`✗ automation_unscheduled → HTTP ${res.status} — the check could not run`)
    FAILED = true
    break unscheduledAutomations
  }
  const slugs = (await res.json()) ?? []
  if (Array.isArray(slugs) && slugs.length) {
    console.error(`✗ ${slugs.length} enabled automation(s) have a schedule but no cron job, so they never run: ${slugs.join(', ')}`)
    console.error('  An `rpc` row with no action.command cannot be recreated by sync_automations_to_cron(); store the command, then schedule it.')
    FAILED = true
  } else {
    console.log('✓ every enabled, scheduled automation has a cron job')
  }
}

// Typesense sync quarantine (99991797679112). A document Typesense rejected
// five times stops being retried; this is the only place a human sees it.
// Warn only: the row is out of public search, but nothing is lost, and a new
// write to the entity clears the quarantine on its own.
{
  const res = await fetch(
    `${BASE}/rest/v1/typesense_search_changes?select=doc_id,last_error&quarantined_at=not.is.null&limit=20`,
    { headers },
  )
  if (!res.ok) {
    console.warn(`⚠ typesense_search_changes quarantine → HTTP ${res.status} (migration 99991797679112 not applied?)`)
  } else {
    const rows = await res.json()
    if (rows.length) {
      console.warn(`⚠ ${rows.length} Typesense document(s) quarantined after repeated rejection:`)
      for (const r of rows) console.warn(`  ${r.doc_id}: ${r.last_error}`)
    } else {
      console.log('✓ no quarantined Typesense documents')
    }
  }
}

// ── Restricted tags on tag pages (catalogue links) ──────────────────
// api_private.check_catalogue_tag_batch resolved an entity's own labels to a
// tag by name and published the link on /tags/:slug with no adult/sensitive
// check: 1,800 public restrooms (category `toilet`) on the adult `toilet` role
// page. 99991798053408 allows a restricted tag only with a reviewed assignment
// (or the entity's own redirect). Zero-invariant; served from the snapshot
// rotation because the scan is slow on a loaded instance.
console.log('')
console.log('Restricted tags in catalogue links')
{
  const res = await fetch(`${BASE}/rest/v1/rpc/catalogue_tag_link_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (res.status === 404) {
    console.warn('⚠ catalogue_tag_link_signals → HTTP 404 — sentinel NOT DEPLOYED (migration 99991798053408). Absence of a check, not absence of defects.')
  } else if (!res.ok) {
    const detail = (await res.text()).slice(0, 200)
    console.error(`✗ catalogue_tag_link_signals → HTTP ${res.status} — the gate could not run. ${detail}`)
    FAILED = true
  } else {
    const s = (await res.json()) ?? {}
    if (s.probe_ok !== true) {
      console.error('✗ catalogue_tag_link_signals did not report probe_ok — the probe is broken')
      FAILED = true
    } else if (Number(s.linked_rows ?? 0) < 100000) {
      console.error(`✗ catalogue_tag_link_signals sees only ${s.linked_rows ?? 0} linked rows — it is measuring nothing, not passing`)
      FAILED = true
    } else if (s.matcher_gated !== true) {
      console.error('✗ check_catalogue_tag_batch no longer calls catalogue_tag_link_allowed — a restatement dropped the adult/sensitive gate')
      FAILED = true
    } else if (!('restricted_unassigned_links' in s)) {
      console.error("✗ catalogue_tag_link_signals has no 'restricted_unassigned_links' key — that check measured NOTHING")
      FAILED = true
    } else if (Number(s.restricted_unassigned_links) > 0) {
      console.error(`✗ ${s.restricted_unassigned_links} adult/sensitive tag link(s) on tag pages without a reviewed assignment: ${(s.examples ?? []).join(', ')}`)
      FAILED = true
    } else {
      console.log(`✓ 0 restricted catalogue links without assignment (${s.linked_rows} linked rows)`)
    }
  }
}

// ── Email event dead-letter queue ───────────────────────────────────
// queer-guide-email-events-dlq has no consumer and keeps messages four days.
// Any backlog means delivery events failed ten retries and need a person:
// docs/operations/email-delivery-recovery.md (inspect, replay with a temporary
// consumer, or discard). Never auto-replayed. Unavailable is not zero.
console.log('')
console.log('Email event dead-letter queue')
{
  let q = null
  try {
    const res = await fetch(`${BASE}/functions/v1/email-operations`, { headers })
    if (res.ok) q = (await res.json())?.queues ?? null
    else await res.body?.cancel()
  } catch { /* reported below */ }
  const dlq = q?.dead_letter
  if (!dlq?.available) {
    console.warn('⚠ email DLQ backlog unavailable (gateway or metrics route unreachable) — not a zero reading')
  } else if (dlq.backlog_count > 0) {
    console.error(`✗ email DLQ holds ${dlq.backlog_count} message(s), oldest ${dlq.oldest_message_at ?? 'unknown'}; follow docs/operations/email-delivery-recovery.md before the 4-day retention drops them`)
    FAILED = true
  } else {
    console.log('✓ email DLQ empty')
  }
}

// Logos and photos (99991798070925). Coverage is advisory; a logo queue with
// pending venue/organization jobs and nothing finished in 24 hours means the
// worker stopped, which reads exactly like "nothing left to do" without this.
// The probe is too slow for PostgREST and is normally read from a snapshot.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/media_coverage_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!res.ok) {
    console.warn(`⚠ media_coverage_signals → HTTP ${res.status} — logo/photo coverage not measured this run`)
  } else {
    const m = (await res.json()) ?? {}
    const pct = (part, whole) => (whole ? `${Math.round((100 * part) / whole)}%` : 'n/a')
    const v = m.venues ?? {}, o = m.organizations ?? {}, e = m.events_upcoming ?? {}
    console.log(`· media coverage: venues logo ${pct(v.with_logo, v.live)} photo ${pct(v.with_photo, v.live)}; organizations logo ${pct(o.with_logo, o.live)} photo ${pct(o.with_photo, o.live)}; upcoming events photo ${pct(e.with_photo, e.live)}; logo review backlog ${m.logo_jobs_review ?? '?'}`)
    if (m.probe_ok !== true || !('logo_jobs_pending' in m)) {
      console.error('✗ media_coverage_signals did not report probe_ok/logo_jobs_pending — the probe is broken')
      FAILED = true
    } else if (Number(m.logo_jobs_pending) > 0 && Number(m.logo_jobs_finished_24h ?? 0) === 0) {
      console.error(`✗ ${m.logo_jobs_pending} venue/organization logo job(s) pending and none finished in 24 h — logo-quality-repair has stopped`)
      FAILED = true
    } else {
      console.log(`✓ logo queue draining (${m.logo_jobs_pending} pending, ${m.logo_jobs_finished_24h} finished in 24 h)`)
    }
  }
}

// Review worklist (99991798304832). It stopped for two days in December 2026 while every page
// still loaded: finished cases stayed listed and no new case appeared.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/get_admin_review_sync_status`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (res.status === 404) {
    console.warn('⚠ get_admin_review_sync_status missing — migration 99991798304832 not applied yet')
  } else if (!res.ok) {
    console.error(`✗ get_admin_review_sync_status → HTTP ${res.status} — review list sync was not measured`)
    FAILED = true
  } else {
    const s = (await res.json()) ?? {}
    if (s.state === 'current' || s.state === 'catching_up') {
      console.log(`✓ review list sync ${s.state} (${s.source_cases} source cases, ${s.pending_cases} waiting)`)
    } else {
      console.error(`✗ review list sync is ${s.state ?? 'unknown'}${s.auto_paused ? ' (auto-paused after failures)' : ''}; last run ${s.last_run_at ?? 'never'}`)
      FAILED = true
    }
  }
}

// Facts that go wrong without an error: a corrected value overwritten by a job, and an event whose
// own source now gives another date. Counts are advisory, a person decides which side is right.
for (const [fn, checked, count, label] of [
  ['human_value_regressions', 'changes_checked', 'regressions', 'corrected value(s) overwritten by an automatic job'],
  ['event_source_date_conflicts', 'events_checked', 'conflicts', 'upcoming event(s) whose source gives another date'],
]) {
  const res = await fetch(`${BASE}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!res.ok) {
    console.warn(`⚠ ${fn} → HTTP ${res.status} — not measured this run`)
    continue
  }
  const s = (await res.json()) ?? {}
  if (s.probe_ok !== true || !Number(s[checked])) {
    console.error(`✗ ${fn} checked ${s[checked] ?? 'no'} rows — it is measuring nothing, not passing`)
    FAILED = true
  } else if (Number(s[count]) > 0) {
    console.warn(`⚠ ${s[count]} ${label} (of ${s[checked]} checked)`)
    for (const x of (s.examples ?? []).slice(0, 10)) {
      console.warn(x.field
        ? `    ${x.source_table}/${x.source_id} ${x.field}: ${JSON.stringify(x.human_value)} → ${JSON.stringify(x.machine_value)}`
        : `    ${x.title} [${x.data_source}]: ours ${x.start_date}, source ${x.source_date} ${x.source_url ?? ''}`)
    }
  } else {
    console.log(`✓ 0 ${label} (${s[checked]} checked)`)
  }
}

// Content rules stopped by their volume alarm (99991798320443), and rules running without their guard.
{
  const res = await fetch(`${BASE}/rest/v1/rpc/content_rule_signals`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (res.status === 404) {
    console.warn('⚠ content_rule_signals missing — migration 99991798320443 not applied yet')
  } else if (!res.ok) {
    console.error(`✗ content_rule_signals → HTTP ${res.status} — content rules were not measured`)
    FAILED = true
  } else {
    const s = (await res.json()) ?? {}
    if (s.probe_ok !== true || !Number(s.rules)) {
      console.error('✗ content_rule_signals found no guarded rules — it is measuring nothing, not passing')
      FAILED = true
    }
    for (const r of s.halted ?? []) {
      console.error(`✗ content rule ${r.slug} stopped by its volume alarm since ${r.since} — decide at /admin/automation/list?automation=${r.slug}`)
      FAILED = true
    }
    for (const slug of s.unguarded ?? []) {
      console.error(`✗ content rule ${slug} runs without its guard — run api_private.content_rule_adopt('${slug}')`)
      FAILED = true
    }
    if (!s.halted?.length && !s.unguarded?.length) console.log(`✓ ${s.rules} content rules guarded, none stopped`)
  }
}

if (SNAPSHOT_USED.length) {
  console.log('')
  console.log(`· ${SNAPSHOT_USED.length} probe(s) read from health_signal_snapshots instead of live: ${SNAPSHOT_USED.join(', ')}`)
}

if (FAILED) {
  console.error('')
  console.error('✗ Pipeline health check FAILED — every section above ran; each ✗ line is a separate problem')
  process.exit(1)
}

console.log('✓ Pipeline health check passed')
