// Identity test for attaching a TripAdvisor location to a venue we already hold.
//
// The search call is already scoped to a small radius around the venue, so
// proximity is given; what proves identity is the NAME (despaced, accent-folded),
// backed by the location's own coordinates from the details call. A name that
// only contains the other is accepted when it is a PREFIX of the other and has >= 5 characters
// ("Renos Relax" vs "Renos Relax Sauna"), never mid-name ("Eagle" vs
// "Golden Eagle Hotel") and never for short names ("Bar" vs "Bar 21").
// Two candidates that both pass block the match: guessing between two places on
// one block is how a rating gets attached to the wrong bar.

import { normalizeName, normalizePhone, extractDomain } from './venue-pipeline-utils.ts'

export const MAX_DISTANCE_M = 150

export interface TaCandidate {
  location_id: string
  name: string
}

export interface TaDetails {
  location_id: string
  name?: string
  latitude?: string | number
  longitude?: string | number
  rating?: string | number
  num_reviews?: string | number
  web_url?: string
  website?: string
  phone?: string
}

export interface VenueForMatch {
  name: string
  latitude: number
  longitude: number
  website?: string | null
  phone?: string | null
}

const despace = (s: unknown) => normalizeName(s).replace(/ /g, '')

export function namesAgree(a: unknown, b: unknown): boolean {
  const x = despace(a)
  const y = despace(b)
  if (!x || !y) return false
  if (x === y) return true
  const [short, long] = x.length <= y.length ? [x, y] : [y, x]
  return short.length >= 5 && long.startsWith(short)
}

/** The single candidate whose name agrees, or null when none or several do. */
export function pickCandidate(venue: VenueForMatch, candidates: TaCandidate[]): TaCandidate | 'ambiguous' | null {
  const hits = candidates.filter((c) => namesAgree(venue.name, c.name))
  if (hits.length === 0) return null
  if (hits.length > 1) return 'ambiguous'
  return hits[0]
}

export function distanceM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const r = (d: number) => (d * Math.PI) / 180
  const h = Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lng2 - lng1) / 2) ** 2
  return 6_371_000 * 2 * Math.asin(Math.min(1, Math.sqrt(h)))
}

export type Verdict =
  | { ok: true; rating: number | null; reviews: number | null; distance: number | null }
  | { ok: false; reason: string }

/** Second check on the details payload: coordinates within bound, plus name (or phone/domain) still agreeing. */
export function verifyDetails(venue: VenueForMatch, d: TaDetails): Verdict {
  const lat = Number(d.latitude)
  const lng = Number(d.longitude)
  const distance = Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)
    ? distanceM(venue.latitude, venue.longitude, lat, lng)
    : null
  if (distance !== null && distance > MAX_DISTANCE_M) return { ok: false, reason: `too_far_${Math.round(distance)}m` }

  const sameName = namesAgree(venue.name, d.name)
  const samePhone = !!normalizePhone(venue.phone) && normalizePhone(venue.phone) === normalizePhone(d.phone)
  const sameDomain = !!extractDomain(venue.website) && extractDomain(venue.website) === extractDomain(d.website)
  if (!sameName && !samePhone && !sameDomain) return { ok: false, reason: 'name_mismatch' }
  // No coordinates on the details payload: only a phone or domain match may stand in for distance.
  if (distance === null && !samePhone && !sameDomain) return { ok: false, reason: 'no_coordinates' }

  const rating = Number(d.rating)
  const reviews = Number(d.num_reviews)
  return {
    ok: true,
    rating: Number.isFinite(rating) && rating >= 1 && rating <= 5 ? rating : null,
    reviews: Number.isFinite(reviews) && reviews >= 0 ? Math.trunc(reviews) : null,
    distance,
  }
}
