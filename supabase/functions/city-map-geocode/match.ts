import { distanceKm } from '../_shared/geo-link-guards.ts'
import type { PhotonFeature } from '../_shared/photon-client.ts'
import { normalise } from '../geography-verify/evidence.ts'

const SETTLEMENTS = new Set(['city', 'town', 'village', 'hamlet', 'borough', 'suburb', 'neighbourhood', 'locality'])
const OSM_TYPES: Record<string, string> = { N: 'node', W: 'way', R: 'relation' }

interface CityIdentity {
  names: string[]
  countryCode: string
  regions: string[]
  latitude: number | null
  longitude: number | null
}

function regionNames(value: string): string[] {
  return value.split('/').map((part) => normalise(part.trim().replace(/^(state|province|canton|region) of\s+/i, '')))
}

export function assessCityPoint(features: PhotonFeature[], city: CityIdentity) {
  const names = new Set(city.names.map(normalise).filter(Boolean))
  const regions = new Set(city.regions.flatMap(regionNames).filter(Boolean))
  const candidates = features.flatMap((feature) => {
    const properties = feature.properties ?? {}
    if (properties.osm_key !== 'place' || !SETTLEMENTS.has(String(properties.osm_value))) return []
    if (String(properties.countrycode).toUpperCase() !== city.countryCode.toUpperCase()) return []
    if (typeof properties.name !== 'string' || !names.has(normalise(properties.name))) return []
    const resultRegions = ['state', 'county', 'district', 'statecode', 'state_code']
      .map((key) => properties[key]).filter((value): value is string => typeof value === 'string')
    if (regions.size && !resultRegions.flatMap(regionNames).some((part) => regions.has(part))) return []

    const point = feature.geometry?.coordinates
    if (feature.geometry?.type !== 'Point' || !point) return []
    const [longitude, latitude] = point
    if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
        !Number.isFinite(longitude) || Math.abs(longitude) > 180 ||
        (latitude === 0 && longitude === 0)) return []
    const existing = { latitude: city.latitude ?? latitude, longitude: city.longitude ?? longitude }
    if ((distanceKm(existing, { latitude, longitude }) ?? Infinity) > 2) {
      return []
    }

    const osmType = OSM_TYPES[String(properties.osm_type)]
    const osmId = String(properties.osm_id)
    const sourceUrl = osmType && /^[1-9]\d*$/.test(osmId)
      ? `https://www.openstreetmap.org/${osmType}/${osmId}`
      : null
    return [{ latitude, longitude, sourceUrl, name: properties.name, regions: resultRegions }]
  })

  const candidate = candidates[0]
  if (!candidate) return { status: 'no_verified_match' as const, candidates: [] }
  // Multiple representations of one settlement are common. Distinct locations are ambiguous.
  if (candidates.some((other) => (distanceKm(candidate, other) ?? Infinity) > 1)) {
    return { status: 'ambiguous_match' as const, candidates: candidates.slice(0, 6) }
  }
  return { status: 'matched' as const, point: candidate }
}
