/**
 * Which country a DISPLAY event takes place in.
 *
 * The feed names a town and never a country, so a third of the upcoming events
 * reached `events` without a country, and nothing can link a city to a row
 * whose country is unknown. The magazine is Swiss, but it also lists Berlin,
 * Paris and Vienna, so "it is in DISPLAY" proves nothing. Each arm below needs
 * something the row itself says; with none, the country stays unknown.
 */

/** Spellings that name one city only. "Zurich", "Geneva" (US towns), "Baden",
 *  "Bern" and "Biel" are left out: they need a second signal. */
const UNAMBIGUOUS = new Set(['zürich', 'genève', 'genf', 'luzern', 'winterthur', 'lausanne', 'basel', 'bienne', 'st. gallen'])

/** First two digits of the Swiss postcodes of the towns DISPLAY lists most.
 *  Austria uses four digits too, so a postcode counts with its town only. */
const POSTCODES: Record<string, string[]> = {
  zürich: ['80'], zurich: ['80'], genève: ['12'], genf: ['12'], geneva: ['12'], luzern: ['60'], lucerne: ['60'],
  basel: ['40'], bern: ['30'], berne: ['30'], winterthur: ['84'], lausanne: ['10'], biel: ['25'], bienne: ['25'],
  'st. gallen': ['90'], baden: ['54'], chur: ['70'], zug: ['63'], aarau: ['50'], thun: ['36'], fribourg: ['17'],
}

export const placeKey = (value: unknown): string =>
  String(value ?? '').normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ')

export interface PlaceFacts {
  city: string | null
  postal: string | null
  venue: string | null
  address: string | null
  /** Links the row itself carries, never display-magazin.ch. */
  links: unknown[]
}

/** What our own data says about the names in this batch. */
export interface KnownSwiss {
  /** Names of cities we hold in Switzerland. */
  cities: Set<string>
  /** `venue|city` and `venue|street` keys of Swiss venues we hold. */
  venues: Set<string>
}

export type CountryEvidence = 'postal_code' | 'known_venue' | 'swiss_website' | 'unambiguous_city'

function swissHost(link: unknown): boolean {
  try {
    const host = new URL(String(link)).hostname.toLowerCase()
    return /\.(?:ch|swiss)$/.test(host) && !/(?:^|\.)display-magazin\.ch$/.test(host)
  } catch { return false }
}

export function venueKeys(venue: unknown, city: unknown, address: unknown): string[] {
  const name = placeKey(venue)
  if (name.length < 3) return []
  // "Kanzleistrasse 52, 8004 Zürich" and "Kanzleistrasse 52" are one street.
  const street = placeKey(String(address ?? '').split(',')[0])
  return [
    ...(placeKey(city) ? [`${name}|${placeKey(city)}`] : []),
    ...(/\d/.test(street) ? [`${name}|${street}`] : []),
  ]
}

export function swissEvidence(facts: PlaceFacts, known: KnownSwiss): CountryEvidence | null {
  const city = placeKey(facts.city)
  if (!city) return null
  if (facts.postal) {
    // Five digits are another country's postcode, whatever the town is called.
    if (!/^\d{4}$/.test(facts.postal)) return null
    const swiss = POSTCODES[city]
    if (swiss) return swiss.includes(facts.postal.slice(0, 2)) ? 'postal_code' : null
  }
  if (venueKeys(facts.venue, facts.city, facts.address).some((key) => known.venues.has(key))) return 'known_venue'
  // A Swiss organiser can hold an event abroad, so the town must be one we know there.
  if (known.cities.has(city) && facts.links.some(swissHost)) return 'swiss_website'
  return UNAMBIGUOUS.has(city) ? 'unambiguous_city' : null
}
