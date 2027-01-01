// Batched Overpass lookups for venue-accessibility-osm. Lives here, not in
// _shared/overpass.ts: that file is pinned byte-for-byte by
// scripts/deploy-supabase-release-guard.mjs (source-osm-venue imports it), and
// changing it blocks every Supabase deploy.
import type { OverpassElement } from '../_shared/overpass.ts'

const AROUND_KEYS = ['amenity', 'tourism', 'leisure', 'shop'] as const

/**
 * One query for several venues. The public mirrors throttle per IP after a
 * dozen requests, and edge functions share an egress IP, so one request per
 * venue never got through (2026-12: 89% of runs "busy"). Union results are
 * deduplicated by Overpass; `elementsNear` assigns them back to each venue.
 */
export function buildBatchAroundQuery(
  points: ReadonlyArray<{ lat: number; lon: number }>,
  radiusM: number,
  timeoutS = 60,
): string {
  const parts = points.flatMap((p) =>
    AROUND_KEYS.map((k) => `  nwr(around:${radiusM},${p.lat},${p.lon})["${k}"];`),
  )
  return `[out:json][timeout:${timeoutS}];\n(\n${parts.join('\n')}\n);\nout tags center;`
}

function distanceM(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const rad = Math.PI / 180
  const dLat = (bLat - aLat) * rad
  const dLon = (bLon - aLon) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLon / 2) ** 2
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)))
}

/**
 * Elements of a batch answer that `around:radiusM` would have returned for this
 * point. A way or relation matches `around` when any of its nodes is inside the
 * radius, while we only see its centre, so those get 100 m of slack; identity
 * still needs the name match in pickMatchingElement.
 */
export function elementsNear(
  elements: ReadonlyArray<OverpassElement>,
  lat: number,
  lon: number,
  radiusM: number,
): OverpassElement[] {
  return elements.filter((e) => {
    const eLat = e.lat ?? e.center?.lat
    const eLon = e.lon ?? e.center?.lon
    if (eLat == null || eLon == null) return false
    const slack = e.type === 'node' ? 0 : 100
    return distanceM(lat, lon, eLat, eLon) <= radiusM + slack
  })
}
