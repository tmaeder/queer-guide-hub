import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { isEventSeries, normalize } from './normalize.ts'

Deno.test('source subject distinguishes parties from physical clubs hosting them', () => {
  for (const description of [
    'Beloved queer techno party series at about blank, known for its garden dance floors.',
    'Aachen\'s queer party, held at the Apollo Kino & Bar every other month.',
    'A recurring LGBTQ+ club night in Bangkok at various venues.',
    'Sunday gay dance party at Marquee with circuit DJs.',
    'San Francisco\'s annual leather and kink street fair in SoMa.',
    'A weekly Thursday-night queer party, founded in 2017.',
    'A recurring queer communal dinner and fundraiser series in New York.',
  ]) assertEquals(isEventSeries(['clubs-parties'], description), true, description)
  for (const description of [
    'Busy gay club in the industrial area with the recurring Tunga party.',
    'Garden pavilion that hosts a gay party on the first Saturday of the month.',
    'A late-night club venue in Barcelona hosting LGBTQ+ party nights.',
    'Gay party bar with Eurovision hits and dancing late into the night.',
    'Queer-owned bar with live bands plus monthly dance parties.',
  ]) assertEquals(isEventSeries(['clubs-parties'], description), false, description)
  assertEquals(isEventSeries(['bars', 'clubs-parties'], 'Long-running, big gay club night, now housed at Heaven.'), false)
})

Deno.test('undated series routes to event review without inventing dates or hosts', () => {
  const result = normalize({ id: '11111111-1111-4111-8111-111111111111', name: 'Buttons Berlin', slug: 'buttons',
    _city: { name: 'Berlin', slug: 'berlin', country_code: 'DE' }, categories: ['clubs-parties'],
    description: 'Beloved queer techno party series at about blank.', address: 'Berlin' })!
  assertEquals(result.table, 'events')
  assertEquals(result.needs_review, true)
  assertEquals(result.normalized.entityType, 'event')
  assertEquals(result.normalized.start_date, undefined)
  assertEquals(result.normalized.venue_name, undefined)
})

Deno.test('pride category preserves actual community centres and nonprofit identities', () => {
  assertEquals(isEventSeries(['pride'], 'Brooklyn Community Pride Center provides support and services through programming.'), false)
  assertEquals(isEventSeries(['pride'], 'LGBTQ+ nonprofit running Pride programming and community support initiatives.'), false)
  assertEquals(isEventSeries(['pride'], 'Annual LGBTQ+ Pride celebration, held each summer.'), true)
})
