import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { brusselsCards, brusselsOccurrences, scanBrussels } from './visit-brussels.ts'

const html = (tag: string, attr: string, data: unknown) =>
  `<${tag} ${attr}="${JSON.stringify(data).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}"></${tag}>`
const translations = (name: string, urlName = 'Cliche') => ({ en: { name, urlName } })
const rawCard = (id: string, name = 'Cliché', extra: Record<string, unknown> = {}) => ({
  id, translations: translations(name), date_start: '2027-02-02', date_end: '2027-02-06', ...extra,
})
const listing = (...cards: Record<string, unknown>[]) =>
  cards.map(c => html('vue-event-card', ':card-object', c)).join('')
const dates = [
  { day: '2027-02-02', start: '19:30:00', end: null, is_canceled: false },
  { day: '2027-02-03', start: '19:30:00', end: null, is_canceled: false },
  { day: '2027-02-04', start: '20:00:00', end: null, is_canceled: false },
  { day: '2027-02-05', start: '20:00:00', end: null, is_canceled: false },
  { day: '2027-02-06', start: '18:00:00', end: null, is_canceled: false },
]
const rawDetail = (extra: Record<string, unknown> = {}) => ({
  ...rawCard('592085'),
  dates,
  translations: {
    en: { name: 'Cliché', urlName: 'Cliche', website: 'https://varia.be/programme/2026-2027/hakim-bouacha/cliche' },
  },
  // The directory place is the parent theatre, not the exact Studio Varia venue.
  place: { id: 625, translations: { en: { name: 'Théâtre Varia', address_city: 'Ixelles', address_line1: 'Rue du Sceptre, 78', address_zip: '1050' } } },
  organizer: { id: 625 },
  ...extra,
})
const detail = (data: unknown) => html('vue-event-detail', ':event', data)
const NOW = Date.parse('2026-12-28T12:00:00Z')
const CARD = brusselsCards(listing(rawCard('592085')))[0]

Deno.test('Cliché: five publisher dates and distinct stable IDs, never today or generic calendar URL', () => {
  const cards = brusselsCards(listing(rawCard('592085'), rawCard('5700026707'), rawCard('592085')))
  assertEquals(cards.map(c => c.id).sort(), ['5700026707', '592085'])
  const result = brusselsOccurrences(detail(rawDetail()), CARD, NOW)
  assert(result.known)
  assertEquals(result.events.map(e => e.start), [
    '2027-02-02T18:30:00.000Z', '2027-02-03T18:30:00.000Z',
    '2027-02-04T19:00:00.000Z', '2027-02-05T19:00:00.000Z', '2027-02-06T17:00:00.000Z',
  ])
  assertEquals(new Set(result.events.map(e => e.id)).size, 5)
  for (const e of result.events) {
    assert(e.id.startsWith('vb-592085-'))
    assertEquals(e.url, 'https://www.visit.brussels/en/visitors/agenda/event-detail.Cliche.592085')
    assertEquals(e.dateEvidenceUrl, e.url)
    assertEquals(e.sourceWebsite, 'https://varia.be/programme/2026-2027/hakim-bouacha/cliche')
    assertEquals(e.ticketUrl, '')
    assertEquals(e.venueName, undefined)
    assertEquals(e.address, undefined)
    assertEquals(e.postalCode, undefined)
    assertEquals(e.end, undefined)
    assertEquals(e.city, 'Ixelles')
  }
  assertEquals(result.events[0].sourceOccurrence, {
    publisher_event_id: '592085', day: '2027-02-02', start: '19:30:00', end: null,
  })
})

Deno.test('rejects mismatched IDs/titles, generic prose, missing details and conflicting occurrence times', () => {
  for (const h of [
    'Cliché 2026-12-28', detail(rawDetail({ id: '5700026707' })),
    detail(rawDetail({ translations: translations('Another event') })),
    detail(rawDetail({ dates: null })), detail(rawDetail()) + detail(rawDetail()),
  ]) {
    assertEquals(brusselsOccurrences(h, CARD, NOW), { known: false, events: [] })
  }
  const malformed = brusselsOccurrences(detail(rawDetail({
    dates: [{ day: '2026-12-28', start: '19:00:00' }, { day: '2027-02-30', start: null },
      { day: '2027-02-02', start: '25:00:00' },
      { day: '2027-02-02', start: '19:30:00', end: '20:00:00' },
      { day: '2027-02-02', start: '19:30:00', end: '21:00:00' }],
  })), CARD, NOW)
  assertEquals(malformed, { known: false, events: [] })
  assertEquals(brusselsCards(listing(rawCard('592085'), rawCard('592085', 'Conflicting title'))), [])
})

Deno.test('keeps explicit date-only, explicit timed end, and distinct place; skips cancelled occurrence', () => {
  const result = brusselsOccurrences(detail(rawDetail({
    dates: [
      { day: '2027-02-02', start: null, end: null },
      { day: '2027-02-03', start: '19:30:00', end: '20:30:00' },
      { day: '2027-02-04', start: '19:30:00', end: null, is_canceled: true },
    ],
    place: { id: 626, translations: { en: { name: 'Studio Varia', address_city: 'Ixelles', address_line1: 'Rue Gray, 154' } } },
    translations: { en: { name: 'Cliché', urlName: 'Cliche', website: 'https://varia.be/' } },
  })), CARD, NOW)
  assert(result.known)
  assertEquals(result.events.map(e => [e.start, e.end, e.venueName, e.address, e.sourceWebsite]), [
    ['2027-02-02', undefined, 'Studio Varia', 'Rue Gray, 154', undefined],
    ['2027-02-03T18:30:00.000Z', '2027-02-03T19:30:00.000Z', 'Studio Varia', 'Rue Gray, 154', undefined],
  ])
})

Deno.test('bounded scanner resumes after verified empty detail pages without refetching first batch', async () => {
  const cards = Array.from({ length: 14 }, (_, i) => rawCard(String(100 + i), `Event ${i}`))
  const source = listing(...cards)
  const read: string[] = []
  const fetchDetail = (url: string) => {
    const id = url.split('.').at(-1)!
    read.push(id)
    const c = cards.find(c => c.id === id)!
    return Promise.resolve(detail({ ...c, dates: [] }))
  }
  const first = await scanBrussels(source, fetchDetail, null, NOW, Date.now() + 5000)
  assert(first.partial)
  assertEquals(read.length, 12)
  const second = await scanBrussels(source, fetchDetail, first.hash, NOW, Date.now() + 5000)
  assertEquals(second.partial, false)
  assertEquals(read.length, 14)
  assertEquals(new Set(read).size, 14)
  assertEquals(second.total, 0)
})

Deno.test('failed detail batch never falls back to listing date or model', async () => {
  const source = listing(rawCard('592085'))
  let failed = false
  try {
    await scanBrussels(source, () => Promise.resolve('Cliché 2027-02-02'), null, NOW, Date.now() + 5000)
  } catch { failed = true }
  assert(failed)
})

Deno.test('an exhibition is one event spanning its open days, not one event per day', () => {
  const exhibitionDates = ['2027-04-07', '2027-04-08', '2027-04-09', '2027-04-11']
    .map(day => ({ day, start: '11:00:00', end: '19:00:00', is_canceled: false }))
  const result = brusselsOccurrences(detail(rawDetail({
    date_start: '2027-04-07', date_end: '2027-04-11', dates: exhibitionDates,
    categories: { main: { id: 23, translations: { en: 'Exhibitions', fr: 'Expositions' } } },
  })), CARD, NOW)
  assert(result.known)
  assertEquals(result.events.length, 1)
  const e = result.events[0]
  assertEquals(e.id, 'vb-592085-run')
  assertEquals(e.start, '2027-04-07T09:00:00.000Z')
  assertEquals(e.end, '2027-04-11T17:00:00.000Z')
  assertEquals(e.dateEvidence, '2027-04-07..2027-04-11')
  assertEquals(e.sourceOccurrence?.open_days, 4)
})

Deno.test('a theatre run keeps one event per performance', () => {
  const result = brusselsOccurrences(detail(rawDetail({
    categories: { main: { id: 49, translations: { en: 'Theatre' } } },
  })), CARD, NOW)
  assertEquals(result.events.length, 5)
})

Deno.test('exhibition run identity stays stable when only its last open day remains', () => {
  const exhibition = rawDetail({
    date_start: '2027-04-07', date_end: '2027-04-11',
    categories: { main: { id: 23 } },
    dates: ['2027-04-07', '2027-04-11']
      .map(day => ({ day, start: '11:00:00', end: '19:00:00' })),
  })
  const all = brusselsOccurrences(detail(exhibition), CARD, NOW)
  const last = brusselsOccurrences(detail(exhibition), CARD, Date.parse('2027-04-11T08:00:00Z'))
  assertEquals(all.events[0].id, 'vb-592085-run')
  assertEquals(last.events[0].id, all.events[0].id)
  assertEquals(last.events[0].start, '2027-04-11T09:00:00.000Z')
  assertEquals(last.events[0].end, '2027-04-11T17:00:00.000Z')
  assertEquals(last.events[0].sourceOccurrence?.open_days, 1)
  assertEquals(brusselsOccurrences(detail(exhibition), CARD, Date.parse('2027-04-13T12:00:00Z')), {
    known: true, events: [],
  })
})

Deno.test('exhibition never substitutes an opening time for an unknown closing time', () => {
  const result = brusselsOccurrences(detail(rawDetail({
    categories: { main: { id: 23 } },
    dates: [
      { day: '2027-02-02', start: '11:00:00', end: '17:00:00' },
      { day: '2027-02-04', start: '11:00:00', end: null },
      { day: '2027-02-06', start: '11:00:00', end: '17:00:00', is_canceled: true },
    ],
  })), CARD, NOW)
  assert(result.known)
  assertEquals(result.events.map(e => [e.id, e.start, e.end, e.timezone]), [
    ['vb-592085-run', '2027-02-02', '2027-02-04', undefined],
  ])
  assertEquals(result.events[0].sourceOccurrence?.end, null)
  assertEquals(result.events[0].sourceOccurrence?.open_days, 2)
})

Deno.test('exhibition counts distinct open dates and uses the latest verified closing period', () => {
  const result = brusselsOccurrences(detail(rawDetail({
    categories: { main: { id: '23' } },
    dates: [
      { day: '2027-02-06', start: '11:00:00', end: '21:00:00' },
      { day: '2027-02-02', start: '10:00:00', end: '17:00:00' },
      { day: '2027-02-06', start: '12:00:00', end: '19:00:00' },
    ],
  })), CARD, NOW)
  assert(result.known)
  const e = result.events[0]
  assertEquals([e.start, e.end], ['2027-02-02T09:00:00.000Z', '2027-02-06T20:00:00.000Z'])
  assertEquals(e.sourceOccurrence?.open_days, 2)
  assertEquals(e.sourceOccurrence?.end, '21:00:00')
})

Deno.test('an exhibition with conflicting or invalid dates never stages a partial range', () => {
  for (const invalid of [
    { day: '2027-02-30', start: '11:00:00', end: '17:00:00' },
    { day: '2027-02-03', start: '25:00:00', end: '17:00:00' },
    { day: '2027-02-03', start: '19:30:00', end: '17:00:00' },
    { day: '2027-02-04', start: '10:00:00', end: 'invalid' },
  ]) {
    const result = brusselsOccurrences(detail(rawDetail({
      categories: { main: { id: 23 } }, dates: [...dates, invalid],
    })), CARD, NOW)
    assertEquals(result, { known: false, events: [] })
  }
})

Deno.test('different explicit category ID wins over inconsistent exhibition label', () => {
  const result = brusselsOccurrences(detail(rawDetail({
    categories: { main: { id: 49, translations: { en: 'Exhibitions' } } },
  })), CARD, NOW)
  assertEquals(result.events.length, 5)
  assert(result.events.every(e => e.id !== 'vb-592085-run'))
})
