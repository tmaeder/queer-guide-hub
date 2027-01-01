// venue-enrich-tripadvisor — attach TripAdvisor id, rating and review count to
// venues we already hold.
//
// Until this existed, TripAdvisor was only a DISCOVERY source (search "gay bar
// <city>"), and the old import never stored location_id: 2,141 venues carried
// data_source='tripadvisor' while tripadvisor_id was empty on all 100k rows.
// This inverts the direction: ask TripAdvisor about a venue by name + coordinates.
//
// Per venue: one location/search call scoped to 200 m around the venue, then —
// only for a single name-agreeing candidate — one details call whose own
// coordinates must sit within 150 m (see _shared/tripadvisor-match.ts).
// Fill-if-empty; every visit is stamped in enrichment_status.tripadvisor so a
// miss is not re-asked for 180 days and the monthly call count is measurable.
//
// COST: the Content API is free up to 5,000 calls/month. The budget is enforced
// here from the stamps (public.tripadvisor_calls_this_month), capped at
// MONTHLY_BUDGET, so the job can never run into paid calls.
//
// Auth: internal secret (job runtime) or admin. Body: { batch_limit?, dry_run?, venue_ids? }

import { getServiceClient, jsonResponse, errorResponse, corsResponse, requireInternalOrAdmin } from '../_shared/supabase-client.ts'
import { withCircuitBreaker, CircuitOpenError } from '../_shared/circuit-breaker.ts'
import { withErrorReporting } from '../_shared/report-api-error.ts'
import { pickCandidate, verifyDetails, type TaCandidate, type TaDetails } from '../_shared/tripadvisor-match.ts'

const API = 'https://api.content.tripadvisor.com/api/v1'
const MONTHLY_BUDGET = 4500
const HEADERS = { Accept: 'application/json', 'User-Agent': 'QueerGuideBot/1.0 (https://queer.guide)' }

interface Venue { id: string; name: string; latitude: number; longitude: number; website: string | null; phone: string | null; enrichment_status: Record<string, unknown> | null }

class TaHttpError extends Error {
  constructor(public status: number, body: string) { super(`TripAdvisor ${status}: ${body.slice(0, 200)}`) }
}

async function taGet(path: string, params: Record<string, string>, key: string): Promise<Record<string, unknown>> {
  const qs = new URLSearchParams({ key, language: 'en', ...params })
  const res = await fetch(`${API}${path}?${qs}`, { headers: { ...HEADERS, Referer: 'https://queer.guide' } })
  if (!res.ok) throw new TaHttpError(res.status, await res.text().catch(() => ''))
  return await res.json()
}

Deno.serve(withErrorReporting('venue-enrich-tripadvisor', async (req) => {
  if (req.method === 'OPTIONS') return corsResponse(req)
  const supabase = getServiceClient()
  const auth = await requireInternalOrAdmin(req, supabase); if (auth instanceof Response) return auth

  const key = Deno.env.get('TRIPADVISOR_API_KEY')
  if (!key) return errorResponse('TRIPADVISOR_API_KEY not set', 500, req)

  const body = await req.json().catch(() => ({}))
  const dryRun = body.dry_run === true
  const batchLimit = Math.min(Math.max(Number(body.batch_limit) || 75, 1), 500)

  const { data: used, error: usedErr } = await supabase.rpc('tripadvisor_calls_this_month')
  if (usedErr) return errorResponse(`budget read failed: ${usedErr.message}`, 500, req)
  const remaining = MONTHLY_BUDGET - Number(used ?? 0)
  // Worst case two calls per venue.
  const limit = Math.min(batchLimit, Math.floor(remaining / 2))
  if (limit <= 0) return jsonResponse({ skipped: 'monthly_budget_exhausted', calls_used: used, budget: MONTHLY_BUDGET }, 200, req)

  let venues: Venue[]
  if (Array.isArray(body.venue_ids) && body.venue_ids.length) {
    const { data, error } = await supabase.from('venues')
      .select('id,name,latitude,longitude,website,phone,enrichment_status')
      .in('id', body.venue_ids.slice(0, limit))
    if (error) return errorResponse(error.message, 500, req)
    venues = (data ?? []) as Venue[]
  } else {
    const { data, error } = await supabase.rpc('venues_due_for_tripadvisor', { p_limit: limit })
    if (error) return errorResponse(error.message, 500, req)
    venues = (data ?? []) as Venue[]
  }

  const tally: Record<string, number> = {}
  const results: Array<Record<string, unknown>> = []
  let calls = 0
  let aborted: string | null = null

  for (const v of venues) {
    let state = 'no_match'
    let venueCalls = 0
    let patch: Record<string, unknown> = {}
    let detail: Record<string, unknown> = {}
    try {
      const search = await withCircuitBreaker(supabase, 'tripadvisor', () => taGet('/location/search', {
        searchQuery: v.name.slice(0, 100),
        latLong: `${v.latitude},${v.longitude}`,
        radius: '0.2',
        radiusUnit: 'km',
      }, key))
      venueCalls++
      const candidates = ((search.data as TaCandidate[] | undefined) ?? []).filter((c) => c?.location_id && c?.name)
      const pick = pickCandidate(v, candidates)
      if (pick === 'ambiguous') {
        state = 'ambiguous'
        detail = { candidates: candidates.slice(0, 5).map((c) => c.location_id) }
      } else if (pick) {
        const d = await withCircuitBreaker(supabase, 'tripadvisor', () => taGet(`/location/${pick.location_id}/details`, { currency: 'USD' }, key)) as unknown as TaDetails
        venueCalls++
        const verdict = verifyDetails(v, d)
        if (verdict.ok) {
          state = 'matched'
          detail = { location_id: pick.location_id, distance_m: verdict.distance === null ? null : Math.round(verdict.distance), web_url: d.web_url ?? null }
          patch = { tripadvisor_id: String(pick.location_id), tripadvisor_rating: verdict.rating, tripadvisor_review_count: verdict.reviews }
        } else {
          state = 'rejected'
          detail = { location_id: pick.location_id, reason: verdict.reason }
        }
      }
    } catch (e) {
      if (e instanceof CircuitOpenError) { aborted = 'circuit_open'; break }
      if (e instanceof TaHttpError && (e.status === 401 || e.status === 403 || e.status === 429)) {
        // Key or quota problem: stop the run instead of stamping every venue as failed.
        aborted = `http_${e.status}: ${e.message.replaceAll(key, '***').slice(0, 240)}`; break
      }
      state = 'error'
      detail = { error: String((e as Error).message).slice(0, 200) }
    }
    calls += venueCalls
    tally[state] = (tally[state] ?? 0) + 1
    results.push({ id: v.id, name: v.name, state, ...detail, ...patch })

    if (dryRun) continue
    const stamp = { at: new Date().toISOString(), state, calls: venueCalls, ...detail }
    const update: Record<string, unknown> = {
      enrichment_status: { ...(v.enrichment_status ?? {}), tripadvisor: stamp },
    }
    if (state === 'matched') {
      Object.assign(update, patch)
      const { data: cur } = await supabase.from('venues').select('platform_ids').eq('id', v.id).single()
      update.platform_ids = { ...((cur?.platform_ids as Record<string, unknown>) ?? {}), tripadvisor: patch.tripadvisor_id }
    }
    // Fill-if-empty: never overwrite an id someone else already wrote.
    const { error } = await supabase.from('venues').update(update).eq('id', v.id).is('tripadvisor_id', null)
    if (error) { tally.write_error = (tally.write_error ?? 0) + 1; results[results.length - 1].write_error = error.message }
  }

  return jsonResponse({
    dry_run: dryRun,
    examined: results.length,
    calls,
    calls_used_before: Number(used ?? 0),
    budget: MONTHLY_BUDGET,
    tally,
    aborted,
    results: results.slice(0, 100),
  }, aborted && results.length === 0 ? 502 : 200, req)
}))
