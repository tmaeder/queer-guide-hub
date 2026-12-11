import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { inheritPageVenueLocation, type PageVenueItem, venueNameKey } from './scan-page-venue.ts'

const f = (value: unknown, confidence = 0.9) => ({ value, confidence, source: 'text+refinement' })

// Shape of the 2026-12-10 lab-oratory.de agenda scan: one venue item carrying
// the city, events carrying only the venue name (spelled differently).
const labVenue: PageVenueItem = {
  detected_type: 'venue',
  fields: { name: f('Lab-oratory'), city: f('Berlin'), address: f('Am Wriezener Bahnhof') },
}
const labEvent = (title: string, venue = 'Lab-Oratory'): PageVenueItem => ({
  detected_type: 'event',
  fields: { title: f(title), start_date: f('2027-01-16T22:00:00'), venue_name: f(venue) },
})

Deno.test('venueNameKey ignores case and punctuation', () => {
  assertEquals(venueNameKey('Lab-oratory'), venueNameKey('Lab.Oratory'))
  assertEquals(venueNameKey('Café Zürich'), venueNameKey('cafe zurich'))
  assertEquals(venueNameKey(null), '')
})

Deno.test('an agenda event inherits the page venue location', () => {
  const { items, inherited } = inheritPageVenueLocation([labVenue, labEvent('Gummi'), labEvent('Sewer System')])
  assertEquals(inherited, 2)
  assertEquals(items[1].fields.city?.value, 'Berlin')
  assertEquals(items[1].fields.address?.value, 'Am Wriezener Bahnhof')
  assertEquals(items[1].fields.city?.source, 'page-venue')
  // venue item and input untouched
  assertEquals(items[0], labVenue)
  assertEquals(labEvent('x').fields.city, undefined)
})

Deno.test('an event at a different venue inherits nothing', () => {
  const { items, inherited } = inheritPageVenueLocation([labVenue, labEvent('Queermas', 'Palais Mascotte')])
  assertEquals(inherited, 0)
  assertEquals(items[1].fields.city, undefined)
})

Deno.test('an event without a venue name inherits nothing', () => {
  const ev: PageVenueItem = { detected_type: 'event', fields: { title: f('Mystery') } }
  assertEquals(inheritPageVenueLocation([labVenue, ev]).inherited, 0)
})

Deno.test('an event with its own location keeps it', () => {
  const ev = labEvent('Away night')
  ev.fields.city = f('Hamburg')
  const { items, inherited } = inheritPageVenueLocation([labVenue, ev])
  assertEquals(inherited, 0)
  assertEquals(items[1].fields.city?.value, 'Hamburg')
})

Deno.test('two same-name venues in different places are ambiguous', () => {
  const other: PageVenueItem = { detected_type: 'venue', fields: { name: f('Lab.Oratory'), city: f('Hamburg') } }
  assertEquals(inheritPageVenueLocation([labVenue, other, labEvent('Gummi')]).inherited, 0)
})

Deno.test('a venue item with no location gives nothing', () => {
  const bare: PageVenueItem = { detected_type: 'venue', fields: { name: f('Lab-oratory') } }
  assertEquals(inheritPageVenueLocation([bare, labEvent('Gummi')]).inherited, 0)
})

Deno.test('zero-confidence and empty values are not inherited', () => {
  const v: PageVenueItem = {
    detected_type: 'venue',
    fields: { name: f('Lab-oratory'), city: f('Berlin'), address: f('', 0.9), country: f('Germany', 0) },
  }
  const { items } = inheritPageVenueLocation([v, labEvent('Gummi')])
  assertEquals(items[1].fields.city?.value, 'Berlin')
  assertEquals(items[1].fields.address, undefined)
  assertEquals(items[1].fields.country, undefined)
})
