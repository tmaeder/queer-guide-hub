import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import {
  type AgendaFeed, chunkText, countryCode, itemListUrls, llmRowsToAgenda, normalizeAgendaEvent,
  parseSquarespace, parseTribePage, splitAddressLine2, localToIso, parseSociableKit, splitFacebookLocation,
  listingLinks, listingPageUrl, placeToAgendaVenue, normalizeAgendaVenue, chunkByEncodedLength, collapseDailyRun, parseVisitBerlin, icsToAgenda, jsonLdToAgenda,
} from './agenda-feeds.ts'
import { extractJsonLdEvents, extractJsonLdPlaces } from './jsonld-event.ts'
import { parseIcs } from './ics-parse.ts'
import { validateEventSourceContract } from './event-source-contract.ts'
import { validateVenueNormalized } from './venue-pipeline-utils.ts'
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

// Rows from the live SociableKit feed behind queerconnect.org/queercalendar (2026-12-20), trimmed.
const SK = {
  events: [
    {
      event_id: '1', event_time_id: '2312713955940057', name: 'Main Street Revue!',
      event_start_utc: '2026-12-27T04:30:00.000Z', event_end_utc: '2026-12-27T07:00:00.000Z',
      description: '<div>Drag &amp; cabaret</div>', html_link: 'https://www.facebook.com/events/2312713955940057',
      event_venue: "Missie B's", location: "Missie B's, 3906 Waddell Ave, Kansas City, MO 64111-2942, United States",
      event_lati: '39.05676729864', event_longi: '-94.595997333527', is_online: '',
    },
    {
      event_id: '2', event_time_id: '', name: 'Passages',
      event_start_utc: '2027-01-07T00:00:00.000Z', event_end_utc: '2027-01-07T02:00:00.000Z',
      event_venue: '2810 E 80th St, Kansas City, MO, United States, Missouri 64132',
      location: '2810 E 80th St, Kansas City, MO 64132-3643, United States', event_lati: '38.98203', event_longi: '-94.55514',
    },
    { event_id: '3', name: 'Old', event_start_utc: '2025-12-31T00:00:00.000Z', event_end_utc: '2025-12-31T02:00:00.000Z' },
    { event_id: '', name: 'No id', event_start_utc: '2027-01-07T00:00:00.000Z' },
  ],
}

Deno.test('sociablekit: UTC instants, Facebook location split, past and id-less rows dropped', () => {
  const ev = parseSociableKit(SK, feed('sociablekit', { timezone: 'America/Chicago', default_country: 'US' }), Date.parse('2026-12-20T12:00:00Z'))
  assertEquals(ev.map((e) => e.id), ['fb-2312713955940057', 'fb-2'])
  assertEquals(ev[0].start, '2026-12-27T04:30:00.000Z')
  assertEquals(ev[0].venueName, "Missie B's")
  assertEquals(ev[0].address, '3906 Waddell Ave')
  assertEquals(ev[0].city, 'Kansas City')
  assertEquals(ev[0].region, 'MO')
  assertEquals(ev[0].postalCode, '64111')
  assertEquals(ev[0].country, 'US')
  assertEquals(ev[0].description, 'Drag & cabaret')
  // A venue field that is only the street line is not a venue name.
  assertEquals(ev[1].venueName, undefined)
  assertEquals(ev[1].address, '2810 E 80th St')
  assert(Math.abs((ev[1].lat ?? 0) - 38.98203) < 1e-9)
})

Deno.test('splitFacebookLocation: venue-less and stateless lines', () => {
  assertEquals(splitFacebookLocation('The Westside Local, 1663 Summit St, Kansas City, MO, United States', 'The Westside Local'),
    { country: 'US', region: 'MO', city: 'Kansas City', venueName: 'The Westside Local', address: '1663 Summit St' })
  assertEquals(splitFacebookLocation('Kansas City, United States', undefined), { country: 'US', city: 'Kansas City' })
})

// Shapes from qmeet.nl (2026-12-20): an events listing paginated with ?page=,
// detail pages under /in/, and a places directory whose pages publish a
// LocalBusiness.
const QMEET_LIST = `
  <a href="/events/amsterdam">Amsterdam</a>
  <a href="/in/amsterdam/1639/persona">Persona</a>
  <a href="/in/amsterdam/1639/persona#top">Persona again</a>
  <a href="https://www.qmeet.nl/in/utrecht/1702/lady-marmalade">Lady Marmalade</a>
  <a href="https://other.example/in/x/1/y">Elsewhere</a>
  <a href="?page=2#eventlist">2</a>`

Deno.test('jsonld_links: same-site detail links matching the pattern, deduped, fragments dropped', () => {
  assertEquals(listingLinks(QMEET_LIST, 'https://www.qmeet.nl/events/', '^/in/'), [
    'https://www.qmeet.nl/in/amsterdam/1639/persona',
    'https://www.qmeet.nl/in/utrecht/1702/lady-marmalade',
  ])
  assertEquals(listingPageUrl('https://www.qmeet.nl/events/', 'page', 1), 'https://www.qmeet.nl/events/')
  assertEquals(listingPageUrl('https://www.qmeet.nl/events/', 'page', 3), 'https://www.qmeet.nl/events/?page=3')
})

const ld = (o: unknown) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`

Deno.test('jsonld places: a LocalBusiness page gives one venue; an event venue does not', () => {
  const place = ld({
    '@context': 'https://schema.org', '@type': 'LocalBusiness', name: 'Black Body',
    address: { '@type': 'PostalAddress', streetAddress: 'Kerkstraat 173', addressLocality: 'Amsterdam', addressCountry: 'NL' },
    geo: { '@type': 'GeoCoordinates', latitude: 52.3634, longitude: 4.88943 },
    url: 'http://www.blackbody.nl/', telephone: '020 626 2553', description: 'A shop on Kerkstraat.',
  })
  const pageUrl = 'https://www.qmeet.nl/place/amsterdam/black-body'
  const places = extractJsonLdPlaces(place, pageUrl)
  assertEquals(places.length, 1)
  const v = placeToAgendaVenue(places[0], feed('jsonld_links', { default_country: 'NL' }))
  assertEquals(v.id, `url-${pageUrl}`)
  assertEquals(v.name, 'Black Body')
  assertEquals(v.address, 'Kerkstraat 173')
  assertEquals(v.city, 'Amsterdam')
  assertEquals(v.country, 'NL')
  assertEquals(v.website, 'http://www.blackbody.nl/')
  assertEquals([v.lat, v.lng], [52.3634, 4.88943])
  const n = normalizeAgendaVenue(v, feed('jsonld_links', { default_country: 'NL' }))
  assertEquals(n.entityType, 'venue')
  assertEquals(n.description, 'A shop on Kerkstraat.')
  // The venue validator reads contacts{}; top-level website alone was W_NO_CONTACT.
  assertEquals(validateVenueNormalized(n as unknown as Record<string, unknown>).warnings.includes('W_NO_CONTACT'), false)

  // An event page: its location Place is the event's venue, not a venue row.
  const event = ld({
    '@context': 'https://schema.org', '@type': 'Event', name: 'Persona', startDate: '2099-12-21T20:00:00+01:00',
    url: 'https://qmeet.nl/in/amsterdam/1639/persona',
    location: { '@type': 'Place', name: 'Eye Filmmuseum', address: { '@type': 'PostalAddress', streetAddress: 'IJpromenade 1', addressLocality: 'Amsterdam', addressCountry: 'NL' } },
  })
  assertEquals(extractJsonLdPlaces(event, 'https://qmeet.nl/in/amsterdam/1639/persona'), [])
  const evs = extractJsonLdEvents(event, 'https://qmeet.nl/in/amsterdam/1639/persona')
  assertEquals(evs.length, 1)
  assertEquals(evs[0].venueName, 'Eye Filmmuseum')

  // A Place that cannot be located is not a venue.
  assertEquals(extractJsonLdPlaces(ld({ '@type': 'LocalBusiness', name: 'Nowhere' }), pageUrl), [])
})

Deno.test('tribe: venue names and addresses are entity-decoded (360.ch "/&nbsp;")', () => {
  const { events, venues } = parseTribePage({
    events: [{
      id: 7, status: 'publish', title: 'Run', utc_start_date: '2099-01-10 08:00:00', url: 'https://360.ch/agenda/run/',
      venue: { id: 9, venue: 'Frontrunners Lausanne /&nbsp;Voqueer', address: 'Quai d&#8217;Ouchy', city: 'Lausanne', country: 'Suisse' },
    }],
  }, feed('tribe', { stage_venues: true }))
  assertEquals(venues[0].name, 'Frontrunners Lausanne / Voqueer')
  assertEquals(venues[0].address, 'Quai d’Ouchy')
  assertEquals(events[0].venueName, 'Frontrunners Lausanne / Voqueer')
})

Deno.test('chunkByEncodedLength: long URL ids split by length, short ids by count', () => {
  const long = Array.from({ length: 300 }, (_, i) => `url-https://qmeet.nl/in/amsterdam/${i}/persona#2027-01-12T11:15:00+01:00`)
  const chunks = chunkByEncodedLength(long, 150, 6_000)
  assertEquals(chunks.flat(), long)
  for (const c of chunks) assert(c.reduce((n, v) => n + encodeURIComponent(v).length + 3, 0) <= 6_000)
  assert(chunks.length > 2)
  const short = Array.from({ length: 300 }, (_, i) => `tribe-${i}`)
  assertEquals(chunkByEncodedLength(short, 150, 6_000).map((c) => c.length), [150, 150])
  assertEquals(chunkByEncodedLength(['x'.repeat(9_000)], 150, 6_000).length, 1)
})

// ── queer filter, guidle, opendatasoft (2026-12-25) ──────────────────────
import { isQueerEvent, guidleOfferUrls, parseOdsRecords } from './agenda-feeds.ts'

Deno.test('isQueerEvent keeps queer events and drops a mis-tagged concert', () => {
  assert(isQueerEvent({ title: 'Prisma', description: 'LGBTQIA+ Treff für Jugendliche' }))
  assert(isQueerEvent({ title: 'BOYAHKASHA! HOLY QUEERMAS', description: '' }))
  assert(isQueerEvent({ title: 'BUTCH/FEMME', description: '' }))
  assert(isQueerEvent({ title: 'Loa Mercury', description: 'Elle revendique sa transidentité.' }))
  assert(isQueerEvent({ title: 'Powwow', description: 'For Two-Spirit people' }))
  assert(!isQueerEvent({ title: 'Visite guidée - Le Marais, du marécage au luxe', description: 'Les petites rues et les beaux hôtels.', categories: ['LGBT'] } as never))
  assert(isQueerEvent({ title: 'Kiki Ball', description: 'Ein Abend für trans* und nicht-binäre Menschen' }))
  assert(!isQueerEvent({ title: 'Within Temptation - Through Fire & Ashes Tour 2027', description: 'Symphonic metal from the Netherlands.' }))
  assert(!isQueerEvent({ title: 'Regenbogenfische basteln', description: 'Für Kinder ab 5' }))
  assert(!isQueerEvent({ title: 'Transport museum open day', description: 'Homogene Gruppen willkommen' }))
})

Deno.test('guidleOfferUrls keeps only event offers on guidle', () => {
  const r = guidleOfferUrls({
    moreExists: false,
    groups: [{ offers: [
      { category: 'Veranstaltungen', url: 'https://www.guidle.com/de/suche/prisma-zug_ASWaTj9' },
      { category: 'Vereine', url: 'https://www.guidle.com/de/suche/wybernet-luzern_AbP9JCp' },
      { category: 'Veranstaltungen', url: 'https://evil.example/x' },
    ] }],
  })
  assertEquals(r.urls, ['https://www.guidle.com/de/suche/prisma-zug_ASWaTj9'])
  assertEquals(r.more, false)
})

Deno.test('parseOdsRecords emits one event per occurrence in the feed timezone', () => {
  const feed = { slug: 'paris-que-faire-lgbt', name: 'x', url: 'https://opendata.paris.fr/api/explore/v2.1/catalog/datasets/que-faire-a-paris-/records', adapter: 'opendatasoft' as const,
    config: { timezone: 'Europe/Paris', default_country: 'FR', default_city: 'Paris' } }
  const evs = parseOdsRecords({ results: [{
    id: '128044', title: '« extraVAGANTE » de Matilda Pierre', url: 'https://www.paris.fr/evenements/x-128044',
    description: '<p>Un manifeste</p>', address_name: 'Le Carreau du Temple', address_street: '4 rue Eugène Spuller', address_zipcode: '75003', address_city: 'Paris',
    lat_lon: { lat: 48.86, lon: 2.36 }, qfap_tags: 'Festivals;LGBT;Théâtre',
    occurrences: '2027-02-06T17:00:00+02:00_2027-02-06T18:45:00+02:00;2027-02-07T16:00:00+02:00_2027-02-07T17:45:00+02:00',
  }] }, feed, Date.UTC(2026, 11, 25))
  assertEquals(evs.length, 2)
  // 17:00 Paris wall time in winter is 16:00 UTC, whatever offset the record claims.
  assertEquals(new Date(evs[0].start).toISOString(), '2027-02-06T16:00:00.000Z')
  assertEquals(evs[0].venueName, 'Le Carreau du Temple')
  assert(evs[0].id !== evs[1].id)
  assert(evs[0].categories!.includes('LGBT'))
})

Deno.test('jsonLdToAgenda reads offset-less times in the feed zone and rolls a past-midnight end', async () => {
  const { jsonLdToAgenda } = await import('./agenda-feeds.ts')
  const feed = { config: { timezone: 'Europe/Zurich' } } as never
  const e = jsonLdToAgenda({ url: 'https://x/e', title: 'Prisma', start: '2027-01-08T19:00', end: '2027-01-08T00:00' } as never, feed)
  assert(new Date(e.start).toISOString() === '2027-01-08T18:00:00.000Z')
  assert(new Date(e.end!).toISOString() === '2027-01-08T23:00:00.000Z')
  const off = jsonLdToAgenda({ url: 'https://x/f', title: 'A', start: '2027-01-08T19:00:00+01:00' } as never, feed)
  assertEquals(off.start, '2027-01-08T19:00:00+01:00')
})

Deno.test('llmRowsToAgenda keeps past events only when include_past is set', () => {
  const now = Date.parse('2026-12-25T12:00:00Z')
  const rows = [{ title: 'Feito Pipa', start: '2026-11-05T20:30' }]
  assertEquals(llmRowsToAgenda(rows, feed('llm_page', { timezone: 'Europe/Zurich' }), now).events.length, 0)
  const kept = llmRowsToAgenda(rows, feed('llm_page', { timezone: 'Europe/Zurich', include_past: true }), now)
  assertEquals(kept.events.length, 1)
  assertEquals(kept.events[0].start, '2026-11-05T19:30:00.000Z')
})

Deno.test('collapseDailyRun joins contiguous whole-day occurrences and leaves anything else', () => {
  const day = (s: string, e: string) => ({ id: 'x', title: 'Arosa Gay Ski Week 2027', start: s, end: e, url: 'https://g/', origin: 'jsonld' })
  const run = [
    day('2027-01-16T23:00:00.000Z', '2027-01-17T23:00:00.000Z'),
    day('2027-01-15T23:00:00.000Z', '2027-01-16T23:00:00.000Z'),
    day('2027-01-17T23:00:00.000Z', '2027-01-18T23:00:00.000Z'),
  ]
  const one = collapseDailyRun(run)
  assertEquals(one.length, 1)
  assertEquals([one[0].start, one[0].end], ['2027-01-15T23:00:00.000Z', '2027-01-18T23:00:00.000Z'])
  const gap = [run[1], day('2027-01-17T23:00:00.000Z', '2027-01-18T23:00:00.000Z')]
  assertEquals(collapseDailyRun(gap).length, 2)
  const evenings = [
    { id: 'x', title: 'Quiz', start: '2027-01-15T19:00:00.000Z', end: '2027-01-15T22:00:00.000Z', url: 'https://g/', origin: 'jsonld' },
    { id: 'x', title: 'Quiz', start: '2027-01-22T19:00:00.000Z', end: '2027-01-22T22:00:00.000Z', url: 'https://g/', origin: 'jsonld' },
  ]
  assertEquals(collapseDailyRun(evenings).length, 2)
})

Deno.test('squarespace: include_past keeps past rows and reads the past list', () => {
  const f: AgendaFeed = { ...feed('squarespace', { include_past: true }), url: 'https://queersocialclub.com/events-portland' }
  const upcoming = (SQS as { upcoming: unknown[] }).upcoming
  const withPast = { upcoming, past: [{ ...(upcoming[0] as object), id: 'old', title: 'Old night' }] }
  const out = parseSquarespace(withPast, f, 1797000000000)
  assertEquals(out.length, upcoming.length + 1)
  assert(out.some((e) => e.title === 'Old night'))
})

Deno.test('squarespace: default New York pin is not a location; times round to the minute', () => {
  const f: AgendaFeed = { ...feed('squarespace', { include_past: true, default_country: 'CH' }), url: 'https://www.kiki.events/' }
  const out = parseSquarespace({ upcoming: [{
    id: 'a', title: 'KIKI x HIVE', startDate: Date.parse('2026-05-22T21:00:00Z') + 258, endDate: Date.parse('2026-05-23T05:00:00Z') + 12,
    location: { addressTitle: 'Frieda&#39;s Büxe', addressLine1: 'Geroldstrasse 5', addressLine2: 'Zürich', markerLat: 40.7207559, markerLng: -74.0007613 },
  }] }, f, 0)
  assertEquals(out[0].venueName, "Frieda's Büxe")
  assertEquals(out[0].lat, undefined)
  assertEquals(out[0].lng, undefined)
  assertEquals(out[0].start, '2026-05-22T21:00:00.000Z')
  assertEquals(out[0].end, '2026-05-23T05:00:00.000Z')
})

Deno.test('visitberlin: cards parse to their next date; ads and exhibitions skipped', async () => {
  const html = await Deno.readTextFile(new URL('./__fixtures__/visitberlin-listing.html', import.meta.url))
  const f: AgendaFeed = { ...feed('visitberlin', { default_city: 'Berlin', default_country: 'DE', timezone: 'Europe/Berlin' }), url: 'https://www.visitberlin.de/de/events-lgbti-berlin' }
  const out = parseVisitBerlin(html, f)
  assertEquals(out.map((e) => e.title).sort(), ['Berlin Uncensored: A History of Sex & Freedom', 'Gayhane'])
  const g = out.find((e) => e.title === 'Gayhane')!
  assertEquals(g.start, '2026-12-26T21:00:00.000Z')
  assertEquals(g.venueName, 'SO36')
  assertEquals(g.url, 'https://www.visitberlin.de/de/event/gayhane')
  const tour = out.find((e) => e.title.startsWith('Berlin Uncensored'))!
  assertEquals([tour.start, tour.end], ['2026-12-26T10:30:00.000Z', '2026-12-26T14:00:00.000Z'])
})

Deno.test('listingPageUrl: zero-based pager', () => {
  const u = 'https://www.visitberlin.de/de/events-lgbti-berlin'
  assertEquals(listingPageUrl(u, 'page', 1, 0), u)
  assertEquals(listingPageUrl(u, 'page', 2, 0), `${u}?page=1`)
  assertEquals(listingPageUrl(u, 'page', 2), `${u}?page=2`)
})

Deno.test('ics: an event with no LOCATION takes the feed default venue; RRULE weekly expands', () => {
  const ics = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:6b2f41d19a1bb', 'SUMMARY:BuntBar', 'RRULE:FREQ=WEEKLY',
    'EXDATE;TZID=Europe/Vienna;VALUE=DATE-TIME:20261224T000000',
    'DTSTART;TZID=Europe/Vienna:20261217T180000', 'DTEND;TZID=Europe/Vienna:20261218T000000', 'END:VEVENT', 'END:VCALENDAR',
  ].join('\r\n')
  const { events } = parseIcs(ics)
  assert(events.length >= 3)
  const f = feed('ics', { default_city: 'Wien', default_country: 'AT', timezone: 'Europe/Vienna', default_venue: 'Das Gugg', default_address: 'Heumühlgasse 14/1', default_postal_code: '1040' })
  const a = icsToAgenda(events[0], f)
  assertEquals([a.venueName, a.address, a.postalCode, a.city], ['Das Gugg', 'Heumühlgasse 14/1', '1040', 'Wien'])
  assert(!events.some((e) => e.start.iso.startsWith('2026-12-24')), 'EXDATE at midnight still removes the 18:00 occurrence')
})

Deno.test('ics: an end at 00:00 on the start date means midnight after', () => {
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:x', 'SUMMARY:LesBiFem Karaoke',
    'DTSTART;TZID=Europe/Vienna:20261230T210000', 'DTEND;TZID=Europe/Vienna:20261230T000000', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n')
  const a = icsToAgenda(parseIcs(ics).events[0], feed('ics', { timezone: 'Europe/Vienna' }))
  assertEquals([a.start, a.end], ['2026-12-30T20:00:00.000Z', '2026-12-30T23:00:00.000Z'])
})

Deno.test('isQueerEvent: Bi+ counts; a word merely starting with bi does not', () => {
  const ev = (title: string) => ({ id: 'x', title, start: '2027-01-06T18:00:00Z', url: 'https://e/', origin: 'jsonld' })
  assert(isQueerEvent(ev('International Bi+ Meet Up')))
  assert(!isQueerEvent(ev('Bingo Night')))
  assert(!isQueerEvent(ev('Big Bike Tour')))
})

Deno.test('jsonLdToAgenda: date_only keeps dates; a doubled path segment collapses', () => {
  const e = { title: 'Vanlife Pride 2027', start: '2027-01-07T12:00', end: '2027-01-10T20:00', description: null,
    url: 'https://pinkuk.com/events//events/north-america/usa/arizona/quartzsite/vanlife-pride-2027', image: null,
    venueName: 'Quartzsite', street: null, city: 'Quartzsite', region: null, postal: null, country: 'US', lat: null, lng: null }
  const a = jsonLdToAgenda(e as never, feed('jsonld_itemlist', { date_only: true }))
  assertEquals([a.start, a.end], ['2027-01-07', '2027-01-10'])
  assertEquals(a.url, 'https://pinkuk.com/events/north-america/usa/arizona/quartzsite/vanlife-pride-2027')
  assertEquals(jsonLdToAgenda({ ...e, url: 'https://x.org/a/b/c' } as never, feed('jsonld_itemlist')).url, 'https://x.org/a/b/c')
})

Deno.test('llm rows: an estimated date is marked and its printed text kept as evidence', () => {
  const now = Date.parse('2026-12-19T00:00:00Z')
  const page = 'Reykjavik Pride\nexpected   August 2027\nPride Somewhere 12 June 2027'
  const rows = [
    { title: 'Reykjavik Pride', start: '2027-08-01', date_status: 'expected', date_text: 'Expected August 2027' },
    { title: 'Pride Somewhere', start: '2027-06-12', date_status: 'confirmed', date_text: '13 June 2027' },
  ]
  const f = feed('llm_page', { date_only: true })
  const [a, b] = llmRowsToAgenda(rows, f, now, page).events.map((e) => normalizeAgendaEvent(e, f).metadata as Record<string, unknown>)
  assertEquals(a.date_status, 'projected')
  assertEquals((a.date_evidence as { quote: string }).quote, 'Expected August 2027')
  assertEquals(b.date_status, undefined)
  // Not on the page: no evidence is stored.
  assertEquals(b.date_evidence, undefined)

  const list = feed('llm_page', { date_only: true, dates_projected: true })
  assertEquals(llmRowsToAgenda(rows, list, now, page).events.map((e) => e.dateStatus), ['projected', 'projected'])
})

Deno.test('Visit Brussels rejects model dates and normalizes only occurrence-detail receipts', () => {
  const f = { ...feed('llm_page', { timezone: 'Europe/Brussels' }), slug: 'visit-brussels-lgbtqia' }
  const now = Date.parse('2026-12-28T00:00:00Z')
  const model = [{ title: 'Cliché', start: '2026-12-28', date_text: '2026-12-28' }]
  assertEquals(llmRowsToAgenda(model, f, now, 'Cliché 2026-12-28'), { events: [], dropped: 1 })
  const detail = 'https://www.visit.brussels/en/visitors/agenda/event-detail.Cliche.592085'
  const normalized = normalizeAgendaEvent({
    id: 'vb-592085-2027-02-02-19:30:00', title: 'Cliché', start: '2027-02-02T18:30:00Z',
    url: detail, ticketUrl: '', sourceWebsite: 'https://varia.be/programme/2026-2027/hakim-bouacha/cliche',
    origin: 'visit_brussels_structured', dateEvidence: '2027-02-02', dateEvidenceUrl: detail,
    sourceOccurrence: { publisher_event_id: '592085', day: '2027-02-02', start: '19:30:00', end: null },
  }, f)
  assertEquals(normalized.website, 'https://varia.be/programme/2026-2027/hakim-bouacha/cliche')
  assertEquals(normalized.ticket_url, '')
  assertEquals(normalized.metadata?.date_evidence, { quote: '2027-02-02', url: detail })
  assertEquals(normalized.metadata?.source_occurrence, {
    publisher_event_id: '592085', day: '2027-02-02', start: '19:30:00', end: null,
  })
})
