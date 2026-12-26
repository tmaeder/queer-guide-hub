// Settles city identities the place audit left in review/unresolved, by evidence only.
// A settlement is recorded only when the shared class guard, coordinates, country and
// exact name all agree. Every other outcome is stamped and retried after 7 days.
import { corsResponse, errorResponse, getServiceClient, jsonResponse, requireInternalOrAdmin } from '../_shared/supabase-client.ts'
import { cityClassVerdict, CITY_COORD_MAX_KM } from '../_shared/city-class-guard.ts'
import { coordinateEvidence, ids, matchesName, values, type WikiEntity } from '../geography-verify/evidence.ts'
import { decideIdentity, nameVariants, runFailed } from './decide.ts'

type Candidate = { id: string; name: string; wikidata_qid: string | null; country_code: string | null; latitude: number; longitude: number; audit_status: string }
// The caller waits 240 s; one city takes at most about 70 s.
const RUN_BUDGET_MS = 90_000
const UA = { 'User-Agent': 'QueerGuide-ReviewCityIdentity/1.0 (https://queer.guide)' }

async function getEntities(qids: string[], props: string): Promise<Record<string, WikiEntity>> {
  const list = [...new Set(qids.filter((q) => /^Q\d+$/.test(q)))].slice(0, 50)
  if (!list.length) return {}
  const url = `https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&languages=en&props=${props}&ids=${list.join('|')}`
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(15000) })
  if (!res.ok) throw new Error(`Wikidata returned HTTP ${res.status}`)
  const body = await res.json()
  return (body.entities ?? {}) as Record<string, WikiEntity>
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return corsResponse(req)
  if (req.method !== 'POST') return errorResponse('Use POST', 405, req)
  const db = getServiceClient()
  const auth = await requireInternalOrAdmin(req, db)
  if (auth instanceof Response) return auth
  const body = await req.json().catch(() => ({}))
  const batch = Math.min(25, Math.max(1, Number(body.batch) || 12))
  let resolveBudget = Math.min(6, Math.max(0, Number(body.resolve) || 3))
  const dryRun = body.dry_run === true
  const summary = { examined: 0, settled: 0, refused: 0, no_identity: 0, undetermined: 0, resolved_qid: 0, record_failed: 0, stopped_early: false, results: [] as unknown[] }

  const { data: candidates, error } = await db.rpc('review_city_identity_candidates', { p_limit: batch })
  if (error) return errorResponse(error.message, 500, req)

  // One city that cannot be saved (a statement timeout on a busy database) must not
  // stop the others: it stays unstamped and is offered again next run.
  const record = async (cityId: string, verdict: string, evidence: Record<string, unknown>): Promise<boolean> => {
    if (dryRun) return true
    const { error: recErr } = await db.rpc('review_city_identity_record', { p_city_id: cityId, p_verdict: verdict, p_evidence: evidence })
    if (!recErr) return true
    summary.record_failed++
    console.error(`record failed for ${cityId}: ${recErr.message}`)
    return false
  }
  const deadline = Date.now() + RUN_BUDGET_MS

  for (const c of (candidates ?? []) as Candidate[]) {
    if (Date.now() > deadline) { summary.stopped_early = true; break }
    summary.examined++
    let qid = c.wikidata_qid
    let attempted = !!qid
    if (!qid && resolveBudget > 0) {
      attempted = true
      resolveBudget--
      // Reuse the guarded identity resolver; it adopts a QID only through its own gates.
      const r = await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/city-factual-backfill`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ phase: 'link', city_ids: [c.id], batch_limit: 1, dry_run: dryRun }),
        signal: AbortSignal.timeout(45000),
      }).catch(() => null)
      await r?.body?.cancel()
      const { data } = await db.from('cities').select('wikidata_qid').eq('id', c.id).maybeSingle()
      qid = data?.wikidata_qid ?? null
      if (qid) summary.resolved_qid++
    }
    if (!qid) {
      // Not attempted this run: leave unstamped so it is picked up again.
      if (!attempted) { summary.examined--; continue }
      if (await record(c.id, 'no_identity', {})) summary.no_identity++
      continue
    }

    let verdictName: string
    let evidence: Record<string, unknown>
    try {
      const entity = (await getEntities([qid], 'labels|aliases|claims'))[qid]
      if (!entity?.claims) throw new Error('entity has no claims')
      const classIds = ids(entity, 'P31')
      const classEntities = await getEntities(classIds, 'labels')
      const labels = classIds.map((id) => classEntities[id]?.labels?.en?.value).filter((l): l is string => !!l)
      const cls = cityClassVerdict(labels)
      const countryEntities = await getEntities(ids(entity, 'P17').slice(0, 3), 'claims')
      const countryCodes = Object.values(countryEntities).flatMap((e) => values(e, 'P297').map(String))
      const coord = coordinateEvidence(entity, c.latitude, c.longitude, CITY_COORD_MAX_KM * 1000)
      const countryMatch = !!c.country_code && countryCodes.includes(c.country_code)
      const nameMatch = nameVariants(c.name).some((n) => matchesName(entity, n))
      evidence = {
        qid, class_ids: classIds, class_labels: labels, class_verdict: cls.verdict, class_reason: cls.reason,
        distance_m: coord.distance === null ? null : Math.round(coord.distance), coordinates_verified: coord.verified,
        country_match: countryMatch, name_match: nameMatch,
      }
      verdictName = decideIdentity({ classVerdict: cls.verdict, labels, coordinatesVerified: coord.verified, countryMatch, nameMatch, auditStatus: c.audit_status })
    } catch (e) {
      verdictName = 'undetermined'
      evidence = { qid, error: e instanceof Error ? e.message : String(e) }
    }

    // A transport failure is not evidence: do not stamp, retry next run.
    if (verdictName === 'undetermined') { summary.undetermined++; continue }
    if (!(await record(c.id, verdictName, evidence))) continue
    if (verdictName === 'settlement') summary.settled++; else summary.refused++
    if (summary.results.length < 25) summary.results.push({ id: c.id, name: c.name, verdict: verdictName, ...evidence })
  }
  // Nothing could be saved at all: that is a failed run, so auto-pause still sees it.
  if (runFailed(summary)) return jsonResponse({ success: false, error: 'record_failed', ...summary }, 500, req)
  return jsonResponse({ success: true, dry_run: dryRun, ...summary }, 200, req)
})
