import { cityNameCandidates } from '../_shared/city-name-normalize.ts'
import { photonSearch } from '../_shared/photon-client.ts'
import { withErrorReporting } from '../_shared/report-api-error.ts'
import { corsResponse, errorResponse, getServiceClient, jsonResponse, requireInternalOrAdmin } from '../_shared/supabase-client.ts'
import { assessCityPoint } from './match.ts'

const UUID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i

interface Snapshot {
  name: string
  name_local: string | null
  latitude: number | null
  longitude: number | null
  countries: { code: string | null; name: string | null } | null
  row_version: string
  updated_at: string
  field_provenance: Record<string, unknown> | null
  enrichment_status: Record<string, unknown> | null
}

Deno.serve(withErrorReporting('city-map-geocode', async (req) => {
  if (req.method === 'OPTIONS') return corsResponse(req)
  if (req.method !== 'POST') return errorResponse('Method not allowed', 405, req)
  const db = getServiceClient()
  const auth = await requireInternalOrAdmin(req, db)
  if (auth instanceof Response) return auth

  const body = await req.json().catch(() => null) as { city_id?: unknown } | null
  const cityId = body?.city_id
  if (typeof cityId !== 'string' || !UUID.test(cityId)) {
    return errorResponse('City ID is required', 400, req)
  }

  const [snapshots, context] = await Promise.all([
    db.rpc('get_city_factual_snapshots', { p_ids: [cityId] }),
    db.from('cities').select('shell_status, name_en, region_name, region_code').eq('id', cityId).maybeSingle(),
  ])
  if (snapshots.error || context.error) return errorResponse('Could not load city', 503, req)

  const city = snapshots.data?.[0] as Snapshot | undefined
  const metadata = context.data
  if (!city || !metadata || metadata.shell_status === 'ghost' || metadata.shell_status === 'merged') {
    return jsonResponse({ status: 'unavailable', items_examined: 0, items_changed: 0 }, 200, req)
  }
  if (city.latitude !== null && city.longitude !== null) {
    return jsonResponse({ status: 'already_located', items_examined: 1, items_changed: 0 }, 200, req)
  }

  const rowVersion = city.row_version
  async function sendToReview(reason: 'missing_identity' | 'no_verified_match' | 'ambiguous_match', candidates: unknown[] = []) {
    const { data, error } = await db.rpc('record_city_map_coordinate_review', {
      p_city_id: cityId,
      p_expected_row_version: rowVersion,
      p_reason: reason,
      p_candidates: candidates,
    })
    if (error || data === 'stale') return errorResponse('Could not record current city evidence', 503, req)
    return jsonResponse({ status: data === 'queued' ? 'review_queued' : 'unavailable',
      reason, items_examined: 1, items_changed: 0 }, 200, req)
  }

  const countryCode = city.countries?.code
  const name = cityNameCandidates(city.name, { country: city.countries?.name }).base
  if (!countryCode || !name) {
    return sendToReview('missing_identity')
  }

  const query = [name, metadata.region_name].filter(Boolean).join(', ')
  const result = await photonSearch(query, { caller: 'city-map-geocode', countryCode, limit: 15 })
  if (!result.ok) return errorResponse('City geocoder unavailable', 503, req)

  const assessment = assessCityPoint(result.data?.features ?? [], {
    names: [name, city.name_local, metadata.name_en].filter((value): value is string => Boolean(value)),
    regions: [metadata.region_name, metadata.region_code, metadata.region_code?.split('-').at(-1)]
      .filter((value): value is string => Boolean(value)),
    countryCode,
    latitude: city.latitude,
    longitude: city.longitude,
  })
  if (assessment.status !== 'matched') {
    return sendToReview(assessment.status, assessment.candidates)
  }

  const point = assessment.point
  const provenance = { ...city.field_provenance }
  const source = {
    source: 'photon:openstreetmap',
    source_url: point.sourceUrl,
    retrieved_at: new Date().toISOString(),
  }
  const patch: Record<string, unknown> = { field_provenance: provenance }
  if (city.latitude === null) {
    patch.latitude = point.latitude
    provenance.latitude = { ...source, value: point.latitude }
  }
  if (city.longitude === null) {
    patch.longitude = point.longitude
    provenance.longitude = { ...source, value: point.longitude }
  }

  const { data, error } = await db.rpc('apply_city_factual_patch', {
    p_city_id: cityId,
    p_expected_row_version: city.row_version,
    p_expected_updated_at: city.updated_at,
    p_expected_provenance: city.field_provenance,
    p_expected_status: city.enrichment_status,
    p_patch: patch,
    p_aliases: [],
    p_locality: null,
  })
  if (error || data?.reason === 'stale_snapshot' || data?.reason === 'review_sweep_running') {
    return errorResponse('City changed during coordinate lookup', 503, req)
  }
  return jsonResponse({ status: data?.status, items_examined: 1, items_changed: data?.status === 'updated' ? 1 : 0 }, 200, req)
}))
