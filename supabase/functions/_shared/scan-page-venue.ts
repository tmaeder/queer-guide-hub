// scan-page-venue — give an event the location its page states once, on the
// venue item, when the event names that venue.
//
// A club's own agenda page prints its address once (header or footer) and then
// lists its nights with just the club name. The structuring pass returns that as
// one venue item with the city/address plus N event items carrying only
// `venue_name`. buildSubmissionRow maps each event from ITS OWN fields, so every
// event was submitted with a venue name and no address, city or coordinates —
// and pipeline-validate rejected all of them with E_NO_LOCATION. Measured
// 2026-12-10 on a lab-oratory.de scan: 31 events, venue item "Lab-oratory /
// Berlin", 0 events with a city.
//
// Conservative on purpose:
//  - only events whose venue_name matches a venue item's name (case and
//    punctuation ignored: "Lab-oratory" = "Lab.Oratory") inherit anything, so a
//    night held elsewhere ("Palais Mascotte" on the Heaven Club page) does not;
//  - two venue items with the same normalised name but different locations are
//    ambiguous and nothing is inherited from either;
//  - only fields the event lacks are filled, at slightly lower confidence, with
//    the source marked so the origin is visible on the row.
//
// Pure (no Deno/network) so it is unit-testable.

export interface PageVenueField {
  value?: unknown
  confidence?: number
  source?: string
}

export interface PageVenueItem {
  detected_type: string
  fields: Record<string, PageVenueField | undefined>
}

const LOCATION_KEYS = ['address', 'city', 'country', 'postal_code'] as const

/** Lowercase, keep only letters and digits (any script). */
export function venueNameKey(name: unknown): string {
  return String(name ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
}

function present(f: PageVenueField | undefined): boolean {
  if (!f || f.value === null || f.value === undefined) return false
  if (typeof f.value === 'string' && f.value.trim() === '') return false
  return (f.confidence ?? 0) > 0
}

function locationSignature(item: PageVenueItem): string {
  return LOCATION_KEYS.map((k) => {
    const f = item.fields[k]
    return present(f) ? String(f!.value).trim().toLowerCase() : ''
  }).join('|')
}

/**
 * Returns the items with event locations filled from the matching venue item.
 * Does not mutate the input. Returns the count of events that inherited.
 */
export function inheritPageVenueLocation<T extends PageVenueItem>(
  items: T[],
): { items: T[]; inherited: number } {
  // name key -> venue item, or null when the name is ambiguous.
  const venues = new Map<string, T | null>()
  for (const item of items) {
    if (item.detected_type !== 'venue' && item.detected_type !== 'hotel') continue
    const key = venueNameKey(item.fields.name?.value)
    if (key.length < 2) continue
    if (!present(item.fields.city) && !present(item.fields.address)) continue
    const seen = venues.get(key)
    if (seen === undefined) venues.set(key, item)
    else if (seen !== null && locationSignature(seen) !== locationSignature(item)) venues.set(key, null)
  }
  if (venues.size === 0) return { items, inherited: 0 }

  let inherited = 0
  const out = items.map((item) => {
    if (item.detected_type !== 'event') return item
    if (present(item.fields.city) || present(item.fields.address)) return item
    const venue = venues.get(venueNameKey(item.fields.venue_name?.value))
    if (!venue) return item
    const fields = { ...item.fields }
    let changed = false
    for (const k of LOCATION_KEYS) {
      const src = venue.fields[k]
      if (present(fields[k]) || !present(src)) continue
      fields[k] = {
        value: src!.value,
        confidence: Math.min(1, (src!.confidence ?? 0) * 0.9),
        source: 'page-venue',
      }
      changed = true
    }
    if (!changed) return item
    inherited++
    return { ...item, fields }
  })
  return { items: out, inherited }
}
