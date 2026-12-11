// submission-venue-resolve — last-chance location for a community event that
// arrives with only a venue name.
//
// pipeline-validate rejects an event with no venue_id, city or coordinates
// (E_NO_LOCATION). On 2026-12-10 that rejected 26 link-scanned Lab.Oratory nights
// whose only location was `venue_name: "Lab-oratory"` — while the venue sat in
// `venues` with a full Berlin address. A name is enough to FIND that venue but
// not to TRUST it: `venues` holds same-name places in different cities ("Castro"
// is a bar in Bangkok; a submission once named "Castro, SF"). So a name match is
// accepted only with a second, independent signal:
//   - the venue's own website is on the same host as a link the submission
//     carries (ticket_url / website / source_url / an image), or
//   - the submission already names the venue's city or country.
// A match is also refused when a second candidate scores within reach of it.
//
// Pure (no Deno/network) so it is unit-testable; the caller does the RPC.

export interface VenueRow {
  id: string
  name: string
  address: string | null
  postal_code?: string | null
  city: string | null
  city_id: string | null
  country_id: string | null
  latitude: number | null
  longitude: number | null
  website: string | null
}

export interface RankedCandidate {
  venue: VenueRow
  score: number
}

/** Host without a leading "www.", lowercased; null for anything that isn't an http(s) URL. */
export function urlHost(u: unknown): string | null {
  if (typeof u !== 'string' || !u.trim()) return null
  try {
    const t = u.trim()
    // Any other scheme (mailto:, tel:, data:) is not a site; a bare "host/path" is.
    if (/^[a-z][a-z0-9+.-]*:/i.test(t) && !/^https?:\/\//i.test(t)) return null
    const raw = /^https?:\/\//i.test(t) ? t : `https://${t}`
    const url = new URL(raw)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    return url.hostname.toLowerCase().replace(/^www\./, '') || null
  } catch {
    return null
  }
}

function nonEmpty(v: unknown): boolean {
  return typeof v === 'string' ? v.trim() !== '' : v !== null && v !== undefined
}

/** True when the submission already carries a location pipeline-validate accepts. */
export function submissionHasLocation(data: Record<string, unknown>): boolean {
  if (nonEmpty(data.venue_id) || nonEmpty(data.city) || nonEmpty(data.address)) return true
  const lat = Number(data.latitude)
  const lng = Number(data.longitude)
  return Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 && lng !== 0
}

/** Every link-like value a submission carries, as hosts. */
export function submissionHosts(data: Record<string, unknown>, sourceUrl?: unknown): Set<string> {
  const hosts = new Set<string>()
  const add = (v: unknown) => {
    const h = urlHost(v)
    if (h) hosts.add(h)
  }
  add(data.ticket_url)
  add(data.website)
  add(data.url)
  add(sourceUrl)
  if (Array.isArray(data.images)) data.images.forEach(add)
  return hosts
}

export const ACCEPT_SCORE = 0.95
/** A runner-up this close to the winner makes the name ambiguous. */
export const AMBIGUITY_MARGIN = 0.1

export type ResolveOutcome =
  | { venue: VenueRow; signal: 'website_host' | 'city' | 'country' }
  | { venue: null; reason: 'no_candidate' | 'weak_match' | 'ambiguous' | 'uncorroborated' }

export function pickCorroboratedVenue(
  candidates: RankedCandidate[],
  data: Record<string, unknown>,
  sourceUrl?: unknown,
): ResolveOutcome {
  const ranked = [...candidates].sort((a, b) => b.score - a.score)
  const top = ranked[0]
  if (!top) return { venue: null, reason: 'no_candidate' }
  if (top.score < ACCEPT_SCORE) return { venue: null, reason: 'weak_match' }
  const runnerUp = ranked[1]
  if (runnerUp && top.score - runnerUp.score < AMBIGUITY_MARGIN) return { venue: null, reason: 'ambiguous' }

  const v = top.venue
  const venueHost = urlHost(v.website)
  if (venueHost && submissionHosts(data, sourceUrl).has(venueHost)) return { venue: v, signal: 'website_host' }
  if (v.city_id && data.city_id === v.city_id) return { venue: v, signal: 'city' }
  if (v.country_id && data.country_id === v.country_id) return { venue: v, signal: 'country' }
  return { venue: null, reason: 'uncorroborated' }
}

/** The location fields written onto the submission data, mirroring a manual venue pick. */
export function venueLocationFields(v: VenueRow): Record<string, unknown> {
  const out: Record<string, unknown> = { venue_id: v.id, venue_name: v.name }
  if (v.address) out.address = v.address
  if (v.postal_code) out.postal_code = v.postal_code
  if (v.city) out.city = v.city
  if (v.city_id) out.city_id = v.city_id
  if (v.country_id) out.country_id = v.country_id
  if (v.latitude != null && v.longitude != null) {
    out.latitude = v.latitude
    out.longitude = v.longitude
  }
  return out
}
