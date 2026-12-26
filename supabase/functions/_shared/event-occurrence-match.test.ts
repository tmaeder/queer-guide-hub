import test from 'node:test'
import assert from 'node:assert/strict'
import { readOccurrence } from './event-occurrence-match.ts'

const event = { title: 'Latin Karaoke', start_date: '2027-02-17T02:30:00+00:00', timezone: 'America/New_York' }
const ld = (...nodes: unknown[]) => `<script type="application/ld+json">${JSON.stringify(nodes)}</script>`
const node = (patch: Record<string, unknown> = {}) => ({ '@type': 'MusicEvent', name: 'Latin Karaoke', startDate: '2027-02-16T21:30:00-05:00', ...patch })

test('a reachable homepage confirms nothing', () => {
  assert.deepEqual(readOccurrence('<h1>Green Lantern</h1><p>Open daily. Karaoke and more.</p>', event), { confirmed: false, eventStatus: null, availability: null })
  assert.equal(readOccurrence('', event).confirmed, false)
})
test("another event's cancellation is not ours", () => {
  const other = node({ name: 'Bear Night', eventStatus: 'https://schema.org/EventCancelled' })
  const otherDay = node({ startDate: '2027-02-09T21:30:00-05:00', eventStatus: 'https://schema.org/EventCancelled' })
  assert.deepEqual(readOccurrence(ld(other, otherDay), event), { confirmed: false, eventStatus: null, availability: null })
  assert.deepEqual(readOccurrence(ld(other, node({ eventStatus: 'https://schema.org/EventScheduled' })), event),
    { confirmed: true, eventStatus: 'https://schema.org/EventScheduled', availability: null })
})
test('the same evening is recognised in local time, UTC and nested lists', () => {
  assert.equal(readOccurrence(ld(node({ startDate: '2027-02-17T02:30:00Z' })), event).confirmed, true)
  assert.equal(readOccurrence(ld({ '@type': 'ItemList', itemListElement: [{ item: node() }] }), event).confirmed, true)
  assert.equal(readOccurrence(ld(node({ eventStatus: 'https://schema.org/EventCancelled' })), event).eventStatus, 'https://schema.org/EventCancelled')
})
test('sold out only when no offer is left', () => {
  const offers = [{ availability: 'https://schema.org/SoldOut' }, { availability: 'https://schema.org/InStock' }]
  assert.match(readOccurrence(ld(node({ offers })), event).availability!, /InStock/)
  assert.match(readOccurrence(ld(node({ offers: offers.slice(0, 1) })), event).availability!, /SoldOut/)
})
test('plain text needs both the title and the full date', () => {
  for (const text of ['Latin Karaoke, February 16, 2027', 'Latin Karaoke am 16.02.2027', 'Latin Karaoke – 16 février 2027'])
    assert.equal(readOccurrence(`<p>${text}</p>`, event).confirmed, true, text)
  for (const text of ['Latin Karaoke every Tuesday', 'Bear Night, February 16, 2027', 'Latin Karaoke, February 16, 2026'])
    assert.equal(readOccurrence(`<p>${text}</p>`, event).confirmed, false, text)
})
