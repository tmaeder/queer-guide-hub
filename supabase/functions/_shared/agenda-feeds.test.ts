import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import {
  type AgendaFeed, chunkText, countryCode, itemListUrls, llmRowsToAgenda, normalizeAgendaEvent,
  parseSquarespace, parseTribePage, splitAddressLine2, localToIso,
} from './agenda-feeds.ts'
import { validateEventSourceContract } from './event-source-contract.ts'
import type { NormalizedItem } from './source-adapter.ts'

const feed = (adapter: AgendaFeed['adapter'], config: AgendaFeed['config'] = {}): AgendaFeed => ({
  slug: 'test', name: 'Test', url: 'https://example.org/agenda/', adapter, config,
})

// Shapes copied from the live 360.ch API (2026-12-19), trimmed.
const TRIBE = {
  events: [
    {
      id: 10014540, status: 'publish', title: 'Bunker &#8211; Sunday', url: 'https://360.ch/agenda/bunker/',
      description: '<p>Attention, augmentation massive de la température tous les dimanches.</p>',
      all_day: false, start_date: '2026-12-20 15:00:00', end_date: '2026-12-20 15:00:00',
      utc_start_date: '2026-12-20 14:00:00', utc_end_date: '2026-12-20 14:00:00', timezone: 'Europe/Zurich',
      cost: '', website: '', image: { url: 'https://360.ch/wp-content/uploads/2022/02/darkstation.webp' },
      categories: [{ name: 'X-rated', slug: 'cruising' }],
      venue: {
        id: 60651, venue: 'Le Romandie', address: "place de l'Europe 1A", city: 'Lausanne', country: 'Suisse',
        province: 'Vaud', phone: '021 311 17 19', website: 'http://www.leromandie.ch', url: 'https://360.ch/lieu/le-romandie/',
      },
    },
    { id: 2, status: 'publish', title: 'Hidden', hide_from_listings: true, utc_start_date: '2026-12-20 14:00:00' },
    { id: 3, status: 'publish', title: 'All day', all_day: true, start_date: '2027-06-12 00:00:00', end_date: '2027-06-13 23:59:59', venue: [] },
  ],
}

Deno.test('tribe: UTC instant, venue, hidden and all-day rows', () => {
  const { events, venues } = parseTribePage(TRIBE, feed('tribe', { timezone: 'Europe/Zurich' }))
  assertEquals(events.length, 2)
  const e = events[0]
  assertEquals(e.id, 'tribe-10014540')
  assertEquals(e.title, 'Bunker – Sunday')
  assertEquals(e.start, '2026-12-20T14:00:00Z')
  assertEquals(e.end, undefined) // end == start means "no end"
  assertEquals(e.country, 'CH')
  assertEquals(e.venueName, 'Le Romandie')
  assertEquals(venues.length, 1)
  assertEquals(venues[0].id, 'tribe-venue-60651')
  assertEquals(events[1].start, '2027-06-12')
  assertEquals(events[1].end, '2027-06-13')
})

// Shape copied from queersocialclub.com/events-portland?format=json.
const SQS = {
  upcoming: [
    {
      id: '6b21aaf5fb979b0e80d060c9', title: 'Queer Coffee Hour Hillsboro', startDate: 1797701400141, endDate: 1797705000141,
      fullUrl: '/events-portland/queer-coffee-hour-hillsboro-1', assetUrl: 'https://images.squarespace-cdn.com/x.png',
      excerpt: '', tags: ['All Ages'], categories: [],
      location: {
        markerLat: 45.5304452, markerLng: -122.9610733, addressTitle: 'Copperhead Coffee',
        addressLine1: '2020 Northeast Cornell Road', addressLine2: 'Hillsboro, Oregon, 97124', addressCountry: 'United States',
      },
    },
    { id: 'old', title: 'Past', startDate: 1, endDate: 2, location: {} },
  ],
}

Deno.test('squarespace: epoch ms, address split, past rows dropped', () => {
  const f: AgendaFeed = { ...feed('squarespace'), url: 'https://queersocialclub.com/events-portland' }
  const out = parseSquarespace(SQS, f, 1797000000000)
  assertEquals(out.length, 1)
  assertEquals(out[0].url, 'https://queersocialclub.com/events-portland/queer-coffee-hour-hillsboro-1')
  assertEquals(out[0].city, 'Hillsboro')
  assertEquals(out[0].region, 'Oregon')
  assertEquals(out[0].postalCode, '97124')
  assertEquals(out[0].country, 'US')
  assert(out[0].start.endsWith('Z'))
})

Deno.test('splitAddressLine2 / countryCode', () => {
  assertEquals(splitAddressLine2('Seattle, Washington, 98133'), { city: 'Seattle', region: 'Washington', postal: '98133' })
  assertEquals(countryCode('Suisse'), 'CH')
  assertEquals(countryCode('de'), 'DE')
  assertEquals(countryCode('Atlantis'), null)
})

Deno.test('llm rows: local time gets the feed zone, bad rows dropped, stable id', () => {
  const f = feed('llm_page', { timezone: 'Europe/Amsterdam', default_country: 'NL' })
  const now = Date.parse('2026-12-19T00:00:00Z')
  const { events, dropped } = llmRowsToAgenda([
    { title: 'Only Fire', start: '2026-12-19T19:00', venue_name: 'Melkweg', city: 'Amsterdam' },
    { title: 'No date', start: 'next friday' },
    { title: 'Past', start: '2026-01-01' },
    { title: 'X', start: '2026-12-20' },
  ], f, now)
  assertEquals(dropped, 3)
  assertEquals(events.length, 1)
  assertEquals(events[0].start, '2026-12-19T18:00:00.000Z')
  assertEquals(events[0].id, 'llm-only-fire-2026-12-19')
  assertEquals(events[0].country, 'NL')
})

Deno.test('llm rows: date_only feeds keep dates', () => {
  const { events } = llmRowsToAgenda(
    [{ title: 'Pride Somewhere', start: '2027-06-12T14:00' }],
    feed('llm_page', { date_only: true }),
    Date.parse('2026-12-19T00:00:00Z'),
  )
  assertEquals(events[0].start, '2027-06-12')
})

Deno.test('localToIso refuses a naive time with no zone', () => {
  assertEquals(localToIso('2026-12-19 19:00:00', undefined), null)
  assertEquals(localToIso('2026-12-19', undefined), '2026-12-19')
})

Deno.test('itemListUrls reads a JSON-LD ItemList', () => {
  const html = `<script type="application/ld+json">{"@type":"ItemList","itemListElement":[{"@type":"ListItem","url":"https://www.justboys.at/events/csd-niebuell"},{"@type":"ListItem","url":"/events/tuntenball-graz"}]}</script>`
  assertEquals(itemListUrls(html, 'https://www.justboys.at/events'), [
    'https://www.justboys.at/events/csd-niebuell',
    'https://www.justboys.at/events/tuntenball-graz',
  ])
})

Deno.test('chunkText respects size and max', () => {
  const text = Array.from({ length: 10 }, (_, i) => `para ${i} ` + 'x'.repeat(50)).join('\n\n')
  const chunks = chunkText(text, 130, 3)
  assertEquals(chunks.length, 3)
  for (const c of chunks) assert(c.length <= 130)
})

Deno.test('normalized events satisfy the event source contract', () => {
  const f = feed('tribe', { timezone: 'Europe/Zurich' })
  for (const e of parseTribePage(TRIBE, f).events) {
    const n = normalizeAgendaEvent(e, f) as unknown as NormalizedItem
    assertEquals(validateEventSourceContract(n).errors, [])
    assertEquals(n.sourceName, 'agenda-test')
  }
})
