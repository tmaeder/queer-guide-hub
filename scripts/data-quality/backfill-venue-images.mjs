#!/usr/bin/env node
/**
 * Drive `venue-imagery` through eligible venues, one pass by offset.
 *
 *   node scripts/data-quality/backfill-venue-images.mjs --tier commons --dry-run
 *   node scripts/data-quality/backfill-venue-images.mjs --tier website --batch 20 --max-batches 10
 *   node scripts/data-quality/backfill-venue-images.mjs --tier commons --from 200
 *
 * Every proposal goes to the "Venue quality" inbox for a human. Read the
 * per-row results of a first run, not only the tallies. Invoked through
 * pg_net so the function's internal secret never leaves the database.
 */
import { execFileSync } from 'node:child_process'

const PROJECT = 'xqeacpakadqfxjxjcewc'
const args = process.argv.slice(2)

function flag(name, fallback) {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback
}

const DRY_RUN = args.includes('--dry-run')
const VERBOSE = args.includes('--verbose') || DRY_RUN
const TIER = flag('tier', 'commons')
const BATCH = Number(flag('batch', 10))
const MAX_BATCHES = Number(flag('max-batches', 40))
const SLEEP_MS = Number(flag('sleep', 3000))
// Resume a run without re-processing (and re-counting misses on) its head.
const FROM = Number(flag('from', 0))
const SLUG = flag('slug', null)

if (!['commons', 'website'].includes(TIER)) {
  console.error(`✗ --tier must be commons | website (got ${TIER})`)
  process.exit(2)
}

function token() {
  if (process.env.SUPABASE_PAT) return process.env.SUPABASE_PAT
  const raw = execFileSync('security', ['find-generic-password', '-s', 'Supabase CLI', '-w'], {
    encoding: 'utf8',
  }).trim()
  return Buffer.from(raw.replace(/^go-keyring-base64:/, ''), 'base64').toString('utf8')
}
const TOKEN = token()

async function sql(query) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT}/database/query`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      'Content-Type': 'application/json',
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
    },
    body: JSON.stringify({ query }),
  })
  if (!res.ok) throw new Error(`mgmt API ${res.status}: ${(await res.text()).slice(0, 300)}`)
  return res.json()
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** Fire the function through pg_net and poll for its response body. */
async function invoke(body, timeoutMs = 300000) {
  const rows = await sql(`
    select net.http_post(
      url := (select 'https://' || '${PROJECT}' || '.supabase.co/functions/v1/venue-imagery'),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-internal-secret',
        (select decrypted_secret from vault.decrypted_secrets where name = 'internal_invoke_secret')
      ),
      body := '${JSON.stringify(body).replace(/'/g, "''")}'::jsonb,
      timeout_milliseconds := ${timeoutMs}
    ) as request_id`)
  const requestId = rows?.[0]?.request_id
  if (!requestId) throw new Error('pg_net returned no request id')

  for (let i = 0; i < 80; i++) {
    await sleep(5000)
    const r = await sql(
      `select status_code, content, error_msg from net._http_response where id = ${requestId} and created > now() - interval '1 hour'`,
    )
    const row = r?.[0]
    if (!row) continue
    if (row.error_msg) throw new Error(`pg_net: ${row.error_msg}`)
    if (row.status_code) {
      try {
        return JSON.parse(row.content)
      } catch {
        throw new Error(`non-JSON response: ${String(row.content).slice(0, 300)}`)
      }
    }
  }
  throw new Error('timed out waiting for the function response')
}

console.log(`venue-imagery · tier=${TIER} batch=${BATCH} from=${FROM} dry_run=${DRY_RUN}`)

let queued = 0
let refused = 0
let errors = 0
const why = new Map()

for (let b = 0; b < MAX_BATCHES; b++) {
  const body = { tier: TIER, batch_size: BATCH, dry_run: DRY_RUN, offset: FROM + b * BATCH }
  if (SLUG) body.slug = SLUG
  // A long run meets transient failures (a dropped fetch, a management-API
  // 500). Both runs of 2026-11-30 died on the first one and sat idle for days,
  // so retry with backoff and only stop after five consecutive failures.
  let out
  for (let attempt = 1; ; attempt++) {
    try {
      out = await invoke(body)
      break
    } catch (err) {
      if (attempt >= 5) {
        console.error(`✗ batch ${b + 1} failed ${attempt} times, stopping: ${err.message}`)
        break
      }
      console.error(`! batch ${b + 1} attempt ${attempt} failed (${err.message}); retrying in ${30 * attempt}s`)
      await sleep(30_000 * attempt)
    }
  }
  if (!out) break
  if (out.tier !== TIER) {
    console.error(`✗ asked for tier=${TIER}, function reports ${out.tier}; stopping`)
    break
  }
  queued += out.queued ?? 0
  refused += out.refused ?? 0
  errors += out.errors ?? 0
  for (const r of out.results ?? []) {
    const key = `${r.decision}:${String(r.why).replace(/:\d+(m|x\d+)$/, '')}`
    why.set(key, (why.get(key) ?? 0) + 1)
    if (VERBOSE) console.log(`   ${r.decision.padEnd(8)} ${String(r.slug).padEnd(40)} ${r.why}${r.url ? '  ' + r.url : ''}`)
  }
  console.log(`batch ${b + 1} (offset ${out.offset}): considered=${out.considered} queued=${out.queued} refused=${out.refused} errors=${out.errors}`)
  if (DRY_RUN || SLUG) break
  if ((out.considered ?? 0) < BATCH) {
    console.log('(reached the end of the work list)')
    break
  }
  await sleep(SLEEP_MS)
}

console.log(`\ntotal: queued=${queued} refused=${refused} errors=${errors}`)
for (const [k, n] of [...why.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(5)}  ${k}`)
