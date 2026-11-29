// Photon geocoder client — ONE implementation, two callers.
//
// Extracted 2026-10-04 from backfill-venue-cities/index.ts, which had the only
// reverse client, and from pipeline-geocode/index.ts, which had the only forward
// one and threw away everything except the coordinates. Both now import from
// here, so the `&lang=en` rule and the `state`-not-`county` rule cannot drift
// apart between them.
//
// WHAT PHOTON RETURNS AND WHY `properties` MATTERS. A hit carries
// `geometry.coordinates` AND a `properties` object with `countrycode`,
// `postcode`, `state`, `city` and `district`. The forward client used to read
// only the coordinates, so a staging row geocoded for `W_NO_COORDS` came back
// still missing country and postcode — the row had paid for the network call
// and kept three of its four gaps. The country and the postcode are in the same
// response, already paid for.
//
// `&lang=en` IS REQUIRED on both endpoints, not a preference: without it the
// same region comes back as "Bayern" for some rows and "Bavaria" for others and
// the values will not group.
//
// Pure transport plus response shaping; no database, no business rules. The
// decision about whether a hit may be ADOPTED belongs to the caller and to
// backfill-venue-cities/geocode-guard.ts.

/** Shaped Photon `properties`. Every field is independently nullable. */
export interface PhotonPlace {
  /** ISO-3166-1 alpha-2, uppercased. Authoritative — Photon resolves the point. */
  countrycode: string | null
  postcode: string | null
  /**
   * First-level administrative region ONLY.
   *
   * Never falls back to Photon's `county`: for Los Angeles that field reads
   * "Los Angeles", which is not a state. Carried over verbatim from the reverse
   * client this was extracted from, where it is a recorded bug fix.
   */
  state: string | null
  city: string | null
  district: string | null
  /**
   * The name of the matched feature itself.
   *
   * Load-bearing, not decorative: for a CITY-level hit Photon returns the
   * toponym here and leaves `city` and `district` UNDEFINED — measured,
   * `Amsterdam, NL` comes back `name=Amsterdam, city=undefined`. A corroboration
   * check that reads only `city` therefore refuses every city-level answer,
   * which is the shape an addressless event row produces.
   */
  name: string | null
}

export interface PhotonHit extends PhotonPlace {
  lat: number
  lng: number
}

const FORWARD_URL = Deno.env.get('PHOTON_URL') ?? 'https://photon.komoot.io/api'
const REVERSE_URL = Deno.env.get('PHOTON_REVERSE_URL') || 'https://photon.komoot.io/reverse'
const UA = 'QueerGuide/1.0 (https://queer.guide)'

function shape(p: Record<string, unknown> | undefined): PhotonPlace {
  const s = (v: unknown): string | null => {
    const t = typeof v === 'string' ? v.trim() : ''
    return t.length > 0 ? t : null
  }
  const cc = s(p?.countrycode)
  return {
    countrycode: cc ? cc.toUpperCase().slice(0, 2) : null,
    postcode: s(p?.postcode),
    state: s(p?.state),
    city: s(p?.city),
    district: s(p?.district),
    name: s(p?.name),
  }
}

/**
 * Forward-geocode a free-text query.
 *
 * THROWS on a rate limit or a non-200; returns null only for a genuine miss
 * (empty feature list, or a hit with no usable geometry). Same contract as
 * `photonReverse`, and for the same reason: a first version of this swallowed
 * every non-200 into `null`, so a 429 was indistinguishable from "this address
 * does not exist" and the caller recorded it as a refusal against the ROW. That
 * is absence of evidence filed as evidence of absence — the failure mode that
 * stamped 6,498 venues as logo-probed while the token was dead.
 *
 * A caller running a batch must therefore catch, and must treat a throw as
 * "ask again later" rather than as a fact about the row.
 */
export async function photonForward(q: string, timeoutMs = 4000): Promise<PhotonHit | null> {
  const url = `${FORWARD_URL}?q=${encodeURIComponent(q)}&limit=1&lang=en`
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { 'User-Agent': UA } })
    if (res.status === 429) throw new Error('photon_rate_limited')
    if (!res.ok) throw new Error(`photon_${res.status}`)
    const body = await res.json() as {
      features?: Array<{ geometry?: { coordinates?: [number, number] }; properties?: Record<string, unknown> }>
    }
    const feature = body.features?.[0]
    const coords = feature?.geometry?.coordinates
    if (!coords || !Number.isFinite(coords[0]) || !Number.isFinite(coords[1])) return null
    // GeoJSON order is [lng, lat]. Reversing these silently puts European
    // venues in the Indian Ocean, so it is asserted in the unit test.
    return { lng: coords[0], lat: coords[1], ...shape(feature?.properties) }
  } finally {
    // No catch: a timeout, an abort or a transport error must reach the caller
    // as "ask again later". Catching here would reinstate the defect the
    // docblock above describes — the throws two lines up would be swallowed and
    // every transport failure would read as a miss.
    clearTimeout(timer)
  }
}

/**
 * Reverse-geocode a point.
 *
 * THROWS on a rate limit or a non-200, unlike the forward client. That contract
 * is load-bearing for the postal queue that calls it: a 429 must be retried
 * with backoff rather than recorded as "this point has no postcode", which
 * would park the row permanently on absence of evidence.
 */
export async function photonReverse(lat: number, lon: number, timeoutMs = 8000): Promise<PhotonPlace | null> {
  const url = `${REVERSE_URL}?lat=${lat}&lon=${lon}&lang=en`
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { 'User-Agent': UA } })
    if (res.status === 429) throw new Error('photon_rate_limited')
    if (!res.ok) throw new Error(`photon_${res.status}`)
    const j = await res.json() as { features?: Array<{ properties?: Record<string, unknown> }> }
    return shape(j.features?.[0]?.properties)
  } finally {
    clearTimeout(timer)
  }
}
