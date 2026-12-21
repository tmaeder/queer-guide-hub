import { buildEventDedupArgs } from '../_shared/event-dedup-args.ts'
import { getServiceClient, jsonResponse, errorResponse, corsResponse, requireInternalOrAdmin } from '../_shared/supabase-client.ts'
import { withErrorReporting } from '../_shared/report-api-error.ts'
import { DEDUP_REGISTRY, decideCandidate } from '../_shared/dedup-engine.ts'
import { citySlugs, cityRecords, getPage, SOURCE_ORIGIN } from './parse.ts'
import { normalize, type StagedRecord } from './normalize.ts'

const PIPELINE = 'lavenderatlas-weekly-sync'
const PROCESS_BATCH_BUDGET_MS = 40_000
const finiteInt = (n: unknown, fallback: number, max: number) => typeof n === 'number' && Number.isInteger(n) && n >= 1 ? Math.min(n, max) : fallback
const key = (v: unknown) => String(v ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
type Client = ReturnType<typeof getServiceClient>
type Cursor = { cities?: string[]; offset?: number; iteration?: number; stats?: Record<string, number> }

async function rpc(client: Client, name: string, args: Record<string, unknown>) {
  const { data, error } = await client.rpc(name, args)
  if (error) throw new Error(`${name}: ${error.message}`)
  return data
}
async function remaining(client: Client, run: string, target: string, action: string): Promise<number> {
  let q = client.from('ingestion_staging').select('id', { count: 'exact', head: true })
    .eq('source_name', 'lavenderatlas').eq('pipeline_run_id', run).eq('target_table', target).eq('disposition', 'pending')
  if (action === 'validate') q = q.eq('ai_validation_status', 'pending')
  else q = q.eq('ai_validation_status', 'approved')
  if (action === 'deduplicate') q = q.eq('dedup_status', 'pending')
  if (action === 'review') q = q.eq('review_status', 'auto').in('dedup_status', ['unique', 'duplicate', 'merge_candidate'])
  if (action === 'commit') q = q.in('dedup_status', ['unique', 'duplicate', 'merge_candidate']).in('review_status', ['auto', 'approved'])
  const { count, error } = await q
  if (error || count === null) throw new Error(`Work count failed: ${error?.message}`)
  return count
}

async function deduplicate(client: Client, run: string, target: string, limit: number) {
  const { data: rows, error } = await client.from('ingestion_staging').select('id, normalized_data')
    .eq('source_name', 'lavenderatlas').eq('pipeline_run_id', run).eq('target_table', target)
    .eq('disposition', 'pending').eq('ai_validation_status', 'approved').eq('dedup_status', 'pending')
    .order('created_at').limit(limit)
  if (error) throw new Error(`Dedup selection failed: ${error.message}`)
  let processed = 0
  const started = performance.now()
  for (const row of rows ?? []) {
    if (processed > 0 && performance.now() - started >= PROCESS_BATCH_BUDGET_MS) break
    const n = row.normalized_data, loc = n.location ?? {}
    let candidates: { entity_id: string; match_type: string; score: number; distance_m: number | null; country: string | null; city?: string; time_diff_hours?: number | null }[]
    if (target === 'venues') {
      // Indexed pg_trgm blockers avoid normalizing the whole global directory for every source row.
      candidates = await rpc(client, 'find_lavenderatlas_venue_candidates', { p_item: n })
    } else {
      const args = buildEventDedupArgs(n)
      if (!args) throw new Error('Cannot deduplicate an event without a start date')
      const result = await rpc(client, 'find_event_identity_candidates', args)
      candidates = (result ?? []).map((c: Record<string, unknown>) => ({ entity_id: String(c.event_id),
        match_type: String(c.match_type), score: Number(c.score), distance_m: c.distance_m == null ? null : Number(c.distance_m), country: c.country == null ? null : String(c.country), time_diff_hours: c.time_diff_hours == null ? null : Number(c.time_diff_hours) }))
    }
    const verdict = decideCandidate(DEDUP_REGISTRY[target === 'venues' ? 'venue' : 'event'],
      candidates.map(c => ({ ...c, score: Number(c.score), time_diff_hours: c.time_diff_hours ?? null })), { itemCountry: loc.country })
    if (verdict.decision === 'duplicate' && target === 'venues') {
      const match = candidates.find(c => c.entity_id === verdict.matchId)
      if (!match?.country || (match.distance_m === null && key(match.city) !== key(loc.city))) {
        verdict.decision = 'merge_candidate'; verdict.action = 'flag_review'
        verdict.guardsFired.push('unconfirmed_country_or_city_without_geo')
      }
    }
    await rpc(client, 'record_lavenderatlas_dedup', { p_run: run, p_staging: row.id, p_verdict: verdict })
    processed++
  }
  return processed
}

Deno.serve(withErrorReporting('source-lavenderatlas', async req => {
  if (req.method === 'OPTIONS') return corsResponse(req)
  if (req.method !== 'POST') return errorResponse('POST required', 405, req)
  const client = getServiceClient()
  const auth = await requireInternalOrAdmin(req, client)
  if (auth instanceof Response) return auth
  try {
    const body = await req.json()
    const dry = body.dry_run === true
    const runId = typeof body.pipeline_run_id === 'string' ? body.pipeline_run_id : null
    const action = String(body.action ?? (runId || dry ? 'fetch' : 'start'))
    const { data: source, error: sourceError } = await client.from('ingestion_sources').select('is_enabled').eq('slug', 'lavenderatlas').maybeSingle()
    if (sourceError) throw new Error(sourceError.message)
    if (!dry && !source?.is_enabled) return jsonResponse({ success: true, skipped: true, reason: 'Lavender Atlas source disabled', items: 0 }, 200, req)
    const invoke = async (name: string, payload: Record<string, unknown>) => {
      const r = await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/${name}`, { method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}` },
        body: JSON.stringify(payload), signal: AbortSignal.timeout(80_000) })
      const result = await r.json()
      if (!r.ok || result.success === false || Number(result.items_failed ?? 0) > 0) throw new Error(`${name} failed: ${result.error ?? `HTTP ${r.status}`}`)
      return result
    }
    if (action === 'start') return jsonResponse(await invoke('pipeline-executor', { action: 'start', pipeline_name: PIPELINE, triggered_by: 'admin', context: { source_name: 'lavenderatlas' } }), 200, req)
    let context: Record<string, unknown> = {}
    if (runId) {
      const { data: run, error } = await client.from('pipeline_runs').select('pipeline_name,status,context').eq('id', runId).single()
      if (error || !run || run.pipeline_name !== PIPELINE || run.status !== 'running') throw new Error('Active Lavender Atlas pipeline run required')
      context = run.context ?? {}
    } else if (!dry) throw new Error('pipeline_run_id is required')
    const cursor = (body.cursor ?? {}) as Cursor
    if (action === 'fetch') {
      let cities = cursor.cities
      if (!cities) {
        const discovered = citySlugs(await getPage(SOURCE_ORIGIN + '/'))
        const selected = body.city_slugs ?? context.lavenderatlas_cities
        if (selected !== undefined && (!Array.isArray(selected) || !selected.length || selected.some((s: unknown) => typeof s !== 'string' || !discovered.includes(s)))) throw new Error('Invalid city selection')
        cities = selected ?? discovered
      }
      if (!Array.isArray(cities) || cities.length > 1000 || cities.some(s => typeof s !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s))) throw new Error('Invalid city continuation')
      let offset = cursor.offset ?? 0
      if (!Number.isInteger(offset) || offset < 0 || offset > cities.length * 2) throw new Error('Invalid page offset')
      const stats = { ...(cursor.stats ?? {}) }
      let items = 0, pages = 0
      const started = Date.now(), pageLimit = finiteInt(body.page_batch, 4, 8)
      const sample: StagedRecord[] = []
      while (offset < cities.length * 2 && pages < pageLimit && (pages === 0 || Date.now() - started < 30_000)) {
        const slug = cities[Math.floor(offset / 2)]
        const url = `${SOURCE_ORIGIN}/${slug}${offset % 2 ? '/events' : ''}`
        const rows = cityRecords(await getPage(url), slug, url).map(normalize).filter((r): r is StagedRecord => r !== null)
        if (dry) sample.push(...rows.slice(0, 2))
        else for (let i = 0; i < rows.length; i += 10) {
          const counts = await rpc(client, 'stage_lavenderatlas_batch', { p_run: runId, p_rows: rows.slice(i, i + 10) })
          for (const [k, v] of Object.entries(counts)) stats[k] = (stats[k] ?? 0) + Number(v)
          items += counts.inserted + counts.refreshed + counts.adopted
        }
        stats.observations = (stats.observations ?? 0) + rows.length
        stats.pages = (stats.pages ?? 0) + 1
        offset++; pages++
        if (offset < cities.length * 2 && pages < pageLimit) await new Promise(resolve => setTimeout(resolve, 500))
      }
      return jsonResponse({ success: true, items, pages, cities: cities.length, has_more: offset < cities.length * 2,
        cursor: { cities, offset, stats }, ...(dry ? { dry_run: true, sample } : {}) }, 200, req)
    }
    if (!['validate', 'deduplicate', 'review', 'commit'].includes(action)) throw new Error('Unknown Lavender Atlas action')
    const target = body.target_table
    if (!['venues', 'events'].includes(target)) throw new Error('target_table must be venues or events')
    if (dry) return jsonResponse({ success: true, items: 0, has_more: false, dry_run: true }, 200, req)
    const limit = finiteInt(body.batch_size, action === 'commit' ? 10 : 25, action === 'deduplicate' ? 10 : 25)
    let items = 0
    if (action === 'validate') {
      const result = await invoke('pipeline-validate', { pipeline_run_id: runId, targetTable: target, batch_size: limit })
      items = Number(result.items_processed ?? result.items ?? 0)
    } else if (action === 'deduplicate') items = await deduplicate(client, runId!, target, limit)
    else if (action === 'review') items = Number(await rpc(client, 'gate_lavenderatlas_batch', { p_run: runId, p_target: target, p_limit: limit }))
    else {
      // Each row gets its own database statement budget. A timed-out row
      // rolls back without undoing earlier commits in this continuation.
      const started = performance.now()
      while (items < limit && performance.now() - started < PROCESS_BATCH_BUDGET_MS) {
        const result = await rpc(client, 'commit_lavenderatlas_batch', { p_run: runId, p_target: target, p_limit: 1 })
        if (result.items_failed) throw new Error(`Scoped commit failed for ${result.items_failed} records; see ingestion audit`)
        if (!result.items_processed) break
        items += result.items_processed
      }
    }
    const left = await remaining(client, runId!, target, action)
    if (left > 0 && items === 0) throw new Error(`${action} made no progress with ${left} eligible records`)
    return jsonResponse({ success: true, items, remaining: left, has_more: left > 0, cursor: { iteration: (cursor.iteration ?? 0) + 1 } }, 200, req)
  } catch (error) { console.error('Lavender Atlas batch failed:', (error as Error).message); return errorResponse((error as Error).message, 500, req) }
}))
