/**
 * The match gate for venue photographs. Pure, no I/O.
 *
 * A venue card shows ONE specific place, so a photo here is a claim about that
 * place. Two sources may make it (2026-11-30):
 *
 *   `wikimedia`      a Commons file geotagged within 150 m of the venue whose
 *                    own title or description names the venue. Free licence,
 *                    credit required.
 *   `venue_website`  the `og:image` the venue publishes on its own site,
 *                    served from its own domain or its site builder's CDN.
 *
 * Every candidate goes to a human. These rules only bound what a reviewer is
 * asked to read, and refuse outright what must never be shown:
 *
 *   - NO PEOPLE AT ALL. A recognisable patron in a photo of a queer bar is an
 *     outing risk, so even "crowd" and "party" refuse. Over-refusing costs a
 *     photo; under-refusing can cost someone their safety.
 *   - No cruising areas or toilets, and no venue hidden as high-risk.
 *   - No named real person (Commons structured data, set by the caller).
 */

import { distanceKm } from './geo-link-guards.ts'
import { sameSiteOrCdn } from './site-icon.ts'
import { corroborates, TAG_IMAGE_REJECT } from './tag-image-guard.ts'

export type VenueImageSource = 'wikimedia' | 'venue_website'

/** Categories that never get a photograph. */
export const VENUE_IMAGE_EXCLUDED_CATEGORIES = new Set(['cruising', 'toilet'])

/** Commons candidates must be geotagged this close to the venue. */
export const VENUE_COMMONS_MAX_M = 150

/**
 * Platforms whose page is not the venue's own site. Found by the first dry run
 * (2026-11-30): 13 of 15 website candidates were misterbandb.com listings, i.e.
 * a third party's photo of a private home.
 */
const PLATFORM_HOSTS = [
  'misterbandb.com', 'airbnb.', 'booking.com', 'tripadvisor.', 'facebook.com',
  'fb.com', 'instagram.com', 'yelp.', 'google.', 'goo.gl', 'linktr.ee',
  'linkin.bio', 'foursquare.com', 'gayout.', 'spartacus.', 'patroc.',
  'squarespace.com', 'wixsite.com', 'eventbrite.', 'tiktok.com', 'x.com',
  'twitter.com', 'youtube.com', 'hotels.com', 'expedia.', 'agoda.',
]

/** True when the "website" is a platform page rather than the venue's own domain. */
export function isPlatformSite(website: string): boolean {
  try {
    const host = new URL(website).hostname.toLowerCase().replace(/^www\./, '')
    return PLATFORM_HOSTS.some((h) => (h.endsWith('.') ? host.startsWith(h) || host.includes(`.${h}`) : host === h || host.endsWith(`.${h}`)))
  } catch {
    return true
  }
}

const MIN_W = 800
const MIN_H = 450

/** Free licences a Commons photo may carry. */
const COMMONS_LICENCE =
  /^(?:CC0(?: 1\.0)?|CC BY(?:-SA)? (?:1\.0|2\.0|2\.5|3\.0|4\.0)(?: [a-z]{2})?|Public domain)$/i

const PEOPLE_WORDS = new Set([
  'woman', 'women', 'man', 'men', 'girl', 'girls', 'boy', 'boys', 'person',
  'people', 'portrait', 'couple', 'lady', 'ladies', 'guy', 'guys', 'model',
  'face', 'selfie', 'crowd', 'crowds', 'patrons', 'guests', 'audience',
  'dancers', 'dancing', 'party', 'partygoers', 'drag', 'performer',
  'performers', 'queen', 'queens', 'bartender', 'staff', 'team', 'friends',
  'kiss', 'kissing', 'naked', 'nude', 'shirtless',
])

/** Filenames and paths that mark a logo or site chrome, not a photograph. */
const NOT_A_PHOTO = /(?<![a-z])(logo|logos|icon|favicon|sprite|badge|placeholder|default[-_]?og|share[-_]?image|wordmark)(?![a-z])/i

/** Site builders' bundled stock libraries: a photo of somewhere else. */
const STOCK_PATH = /\/(?:isteam\/)?stock\/|unsplash\.com|pexels\.com|shutterstock|istockphoto|gettyimages|adobestock/i

function tokens(value: string): string[] {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
}

/**
 * True when the candidate's own words mention people. Words of the venue's own
 * name do not count: "The Queen's Head" and "Drag Bar" are names, not people.
 */
export function showsVenuePeople(text: string, venueName = ''): boolean {
  const own = new Set(tokens(venueName))
  return tokens(text).some((t) => PEOPLE_WORDS.has(t) && !own.has(t))
}

export interface VenueRow {
  name: string
  category: string | null
  website: string | null
  safety_gated: boolean | null
  latitude: number | string | null
  longitude: number | string | null
}

/** Why a venue may not have a photo at all, or null when it may. */
export function venueIneligible(v: VenueRow): string | null {
  if (VENUE_IMAGE_EXCLUDED_CATEGORIES.has(v.category ?? '')) return `excluded_category:${v.category}`
  if (v.safety_gated) return 'safety_gated'
  return null
}

export interface VenueImageCandidate {
  url: string
  source: VenueImageSource
  /** Commons file title, or the page the og:image was read from. */
  sourceRef: string
  /** The candidate's own words: file title + description, or og:title + og:image:alt. */
  text: string
  license: string | null
  attribution: string | null
  width?: number
  height?: number
  /** Commons only: the file's own geotag. */
  latitude?: number | null
  longitude?: number | null
  /** Commons only: structured data depicts a specific human. Set by the caller. */
  depictsNamedPerson?: boolean
}

export type VenueImageVerdict =
  | { decision: 'review'; why: string }
  | { decision: 'refuse'; why: string }

export function venueImageVerdict(v: VenueRow, c: VenueImageCandidate): VenueImageVerdict {
  const ineligible = venueIneligible(v)
  if (ineligible) return { decision: 'refuse', why: ineligible }

  if (!/^https:\/\//i.test(c.url)) return { decision: 'refuse', why: 'not_https' }
  if (!c.license?.trim()) return { decision: 'refuse', why: 'no_license' }
  if (!c.attribution?.trim()) return { decision: 'refuse', why: 'no_attribution' }
  if (c.depictsNamedPerson) return { decision: 'refuse', why: 'depicts_named_person' }

  const path = (() => {
    try {
      return decodeURIComponent(new URL(c.url).pathname)
    } catch {
      return c.url
    }
  })()
  if (TAG_IMAGE_REJECT.test(c.sourceRef) || TAG_IMAGE_REJECT.test(path)) {
    return { decision: 'refuse', why: 'not_photographic' }
  }
  if (c.source === 'venue_website' && STOCK_PATH.test(c.url)) {
    return { decision: 'refuse', why: 'stock_image' }
  }
  if (NOT_A_PHOTO.test(path) || (c.source === 'wikimedia' && NOT_A_PHOTO.test(c.sourceRef))) {
    return { decision: 'refuse', why: 'looks_like_logo' }
  }
  if ((c.width ?? 0) > 0 && (c.height ?? 0) > 0) {
    if (c.width! < MIN_W || c.height! < MIN_H) {
      return { decision: 'refuse', why: `too_small:${c.width}x${c.height}` }
    }
    // Cards crop to 16:10. A portrait photo loses most of the building, and a
    // near-square image on a website is almost always a logo or an avatar.
    if (c.width! / c.height! < 1.2) {
      return { decision: 'refuse', why: `not_landscape:${c.width}x${c.height}` }
    }
  }

  if (showsVenuePeople(`${c.sourceRef} ${c.text}`, v.name)) return { decision: 'refuse', why: 'people' }

  if (c.source === 'wikimedia') {
    if (!COMMONS_LICENCE.test(c.license.trim())) return { decision: 'refuse', why: `licence:${c.license}` }
    const km =
      c.latitude != null && c.longitude != null
        ? distanceKm({ latitude: c.latitude, longitude: c.longitude }, { latitude: v.latitude, longitude: v.longitude })
        : null
    if (km === null) return { decision: 'refuse', why: 'no_geotag' }
    if (km * 1000 > VENUE_COMMONS_MAX_M) return { decision: 'refuse', why: `too_far:${Math.round(km * 1000)}m` }
    if (!corroborates(v.name, [], `${c.sourceRef} ${c.text}`)) return { decision: 'refuse', why: 'no_corroboration' }
    return { decision: 'review', why: `commons:${Math.round(km * 1000)}m` }
  }

  if (!v.website || isPlatformSite(v.website)) return { decision: 'refuse', why: 'platform_site' }
  if (!sameSiteOrCdn(c.url, v.website)) return { decision: 'refuse', why: 'off_site' }
  // An expired domain re-registered by someone else still serves an og:image.
  // The page's own title must name the venue (Tropicana Beach Club's domain
  // now serves a casino site).
  if (!corroborates(v.name, [], c.text)) return { decision: 'refuse', why: 'page_does_not_name_venue' }
  return { decision: 'review', why: 'venue_website' }
}
