// Shaped Photon answers for callers that need the whole place, not just the
// coordinates. Transport, upstream selection (self-hosted vs komoot), the
// circuit breaker and metrics all stay in photon-client.ts — this file only
// shapes `properties` and fixes the error contract.
//
// WHY `properties` MATTERS. A hit carries `geometry.coordinates` AND a
// `properties` object with `countrycode`, `postcode`, `state`, `city` and
// `name`. A caller that reads only the coordinates pays for the network call
// and keeps the country and postcode gaps the same response could have filled.
//
// ERROR CONTRACT. Both functions THROW when Photon did not answer (rate limit,
// non-200, network error) and return null only for a genuine miss. Folding a
// 429 into null makes "ask again later" indistinguishable from "this address
// does not exist", and a batch caller would record it as a fact about the row.

import {
  photonReverse as rawReverse,
  photonSearch,
  photonThrottleMs,
  type PhotonResult,
  type PhotonUpstream,
} from './photon-client.ts'

/** Shaped Photon `properties`. Every field is independently nullable. */
export interface PhotonPlace {
  /** ISO-3166-1 alpha-2, uppercased. */
  countrycode: string | null
  postcode: string | null
  /**
   * First-level administrative region ONLY. Never falls back to `county`:
   * for Los Angeles that field reads "Los Angeles", which is not a state.
   */
  state: string | null
  city: string | null
  district: string | null
  /**
   * The matched feature's own name. For a CITY-level hit Photon leaves `city`
   * undefined and puts the toponym here (`Amsterdam, NL` comes back
   * `name=Amsterdam`), so a corroboration check must read this too.
   */
  name: string | null
  /** Premise evidence; absent on city/district/street-only results. */
  street?: string
  houseNumber?: string
}

export interface PhotonHit extends PhotonPlace {
  lat: number
  lng: number
}

let lastUpstream: PhotonUpstream = 'komoot'

/** Wait as long as the upstream that answered last asks for between requests. */
export function photonPause(): Promise<void> {
  return new Promise((r) => setTimeout(r, photonThrottleMs(lastUpstream)))
}

function shape(p: Record<string, unknown> | undefined): PhotonPlace {
  const s = (v: unknown): string | null => {
    const t = typeof v === 'string' ? v.trim() : ''
    return t.length > 0 ? t : null
  }
  const cc = s(p?.countrycode)
  const street = s(p?.street)
  const houseNumber = s(p?.housenumber)
  return {
    countrycode: cc ? cc.toUpperCase().slice(0, 2) : null,
    postcode: s(p?.postcode),
    state: s(p?.state),
    city: s(p?.city),
    district: s(p?.district),
    name: s(p?.name),
    ...(street ? { street } : {}),
    ...(houseNumber ? { houseNumber } : {}),
  }
}

function settle(r: PhotonResult): void {
  lastUpstream = r.upstream
  if (r.status === 429) throw new Error('photon_rate_limited')
  if (!r.ok) throw new Error(`photon_${r.status || r.reason || 'unavailable'}`)
}

/** Forward-geocode a query. Throws when Photon did not answer; null on a miss. */
export async function photonForward(q: string, caller: string): Promise<PhotonHit | null> {
  const r = await photonSearch(q, { caller, lang: 'en', limit: 1 })
  settle(r)
  const feature = r.data?.features?.[0]
  const coords = feature?.geometry?.coordinates
  if (!coords || !Number.isFinite(coords[0]) || !Number.isFinite(coords[1])) return null
  // GeoJSON order is [lng, lat].
  return { lng: coords[0], lat: coords[1], ...shape(feature?.properties) }
}

/** Reverse-geocode a point. Throws when Photon did not answer; null on a miss. */
export async function photonReverse(lat: number, lon: number, caller: string): Promise<PhotonPlace | null> {
  const r = await rawReverse(lat, lon, { caller, lang: 'en' })
  settle(r)
  const feature = r.data?.features?.[0]
  return feature ? shape(feature.properties) : null
}
