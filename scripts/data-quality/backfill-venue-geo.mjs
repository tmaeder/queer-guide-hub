#!/usr/bin/env node
// Backfill coordinates for live venues that have an address but no lat/lng.
//
// Among genuinely live venues (excluding duplicates/archived/refuge-restrooms)
// ~1,454 had no coordinates — all of them carry a street address. Exact city_id
// name-matching resolved almost none (the city text rarely maps to a known
// city), so the real fix is geocoding the address: that puts the venue on the
// map, and the write-time venue_coord_guard trigger + venues_misplaced sweep
// catch any result that disagrees with a known city (snap / needs_attention).
//
// Only exact premises-level Photon results with a current public, canonical
// venue and verified structured address are eligible. No locality/region fallback.
// Dry run is the default; --apply explicitly writes validated rows only with
// a current venue+city snapshot. One atomic statement audits actual writes.
// Unresolved, ambiguous, protected or linked-organisation/event rows are untouched.
//
// Auth: Supabase Management API via the macOS-keychain CLI token (house pattern;
//   set SUPABASE_PAT to override). No service-role key needed.
//
// Usage:
//   node scripts/data-quality/backfill-venue-geo.mjs            # read-only plan
//   node scripts/data-quality/backfill-venue-geo.mjs --limit 50 # cap (testing)
//   node scripts/data-quality/backfill-venue-geo.mjs --apply     # explicit write

import { execFileSync } from 'node:child_process'
import { photonPause, photonSearch } from '../lib/photon.mjs'
import { requestExactPremise, scanSql, writeSql } from '../lib/venue-geo-premise.mjs'

const PROJECT = 'xqeacpakadqfxjxjcewc'
const args = process.argv.slice(2)
const DRY = !args.includes('--apply') || args.includes('--dry-run')
const LIMIT = Number(args[args.indexOf('--limit') + 1]) || Infinity
const SCAN = 200          // rows pulled per keyset page
const FLUSH = 100         // rows per write batch

function token() {
  if (process.env.SUPABASE_PAT) return process.env.SUPABASE_PAT
  const raw = execFileSync('security', ['find-generic-password', '-s', 'Supabase CLI', '-w'], { encoding: 'utf8' }).trim()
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
async function geocode(v) {
  return requestExactPremise(v, {readCurrent: sql, search: photonSearch})
}

async function flush(rows) {
  if (!rows.length || DRY) return 0
  const result = await sql(writeSql(rows))
  if (!Array.isArray(result) || result.length !== 1 || result[0].atomic_guard !== 1 || result[0].written !== result[0].audited) {
    throw new Error('Unexpected atomic coordinate update result; stop and inspect')
  }
  return result[0].written
}

async function main() {
  console.log(`[geo] ${DRY ? 'DRY-RUN ' : ''}geocoding coord-less venues with an address …`)
  let after = '00000000-0000-0000-0000-000000000000'
  let scanned = 0, geocoded = 0, failed = 0, written = 0
  const pending = []

  for (;;) {
    if (geocoded >= LIMIT) break
    const rows = await sql(scanSql(after, SCAN))
    if (!rows.length) break

    for (const v of rows) {
      after = v.id
      scanned++
      if (geocoded >= LIMIT) break
      const c = await geocode(v)
      await photonPause()
      if (!c) { failed++; continue }
      pending.push({id:v.id,snapshot:v.snapshot,city_snapshot:v.city_snapshot,...c})
      geocoded++
      if (pending.length >= FLUSH) {
        written += await flush(pending.splice(0))
        console.log(`  scanned ${scanned} · geocoded ${geocoded} · failed ${failed} · written ${written}`)
        await sleep(200)
      }
    }
  }
  written += await flush(pending.splice(0))
  console.log(`[geo] done — scanned ${scanned}, geocoded ${geocoded}, failed ${failed}, written ${written}${DRY ? ' (dry-run, no writes)' : ''}`)
}

await main()
