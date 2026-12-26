import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import type { AgendaEvent, AgendaFeed } from '../_shared/agenda-feeds.ts'
import { parseTribePage } from '../_shared/agenda-feeds.ts'
import { knownSourceAnomaly } from './known-source-anomalies.ts'

const feed: AgendaFeed = {
  slug: '360-ch', name: '360° agenda LGBTQ', url: 'https://360.ch/agenda-lgbtq/',
  adapter: 'tribe', config: { timezone: 'Europe/Zurich' },
}
const raw = {
  id: 10016208, status: 'publish', title: 'Natation avec H2O Genève',
  url: 'https://360.ch/agenda/natation-avec-h2o-geneve-2-2/2027-03-12/',
  utc_start_date: '2027-03-12 19:30:00',
  utc_end_date: '2027-12-26 19:30:00',
  timezone: 'Europe/Zurich',
  venue: { venue: 'Piscine du Lignon' },
}

Deno.test('360 source: known malformed H2O duration is detected from actual Tribe shape', () => {
  const [e] = parseTribePage({ events: [raw] }, feed).events
  assertEquals(e.start, '2027-03-12T19:30:00Z')
  assertEquals(e.end, '2027-12-26T19:30:00Z')
  assertEquals(knownSourceAnomaly(feed, e), 'h2o_swim_instance_duration')
  assertEquals(knownSourceAnomaly(feed, e), 'h2o_swim_instance_duration')
})

Deno.test('360 source: permit corrected H2O timestamps; preserve other multi-day and overnight events', () => {
  const [e] = parseTribePage({ events: [raw] }, feed).events
  const corrected: AgendaEvent = { ...e, start: '2027-03-12T19:45:00Z', end: '2027-03-12T20:45:00Z' }
  assertEquals(knownSourceAnomaly(feed, corrected), undefined)
  assertEquals(knownSourceAnomaly(feed, { ...e, title: 'Multi-day festival', url: 'https://360.ch/agenda/festival/2027-03-12/' }), undefined)
  assertEquals(knownSourceAnomaly(feed, { ...e, start: '2027-03-12T23:00:00Z', end: '2027-03-13T03:00:00Z' }), undefined)
  assertEquals(knownSourceAnomaly(feed, { ...e, url: 'https://other.example/agenda/natation-avec-h2o-geneve-2-2/2027-03-12/' }), undefined)
  assertEquals(knownSourceAnomaly({ ...feed, slug: 'other-feed' }, e), undefined)
  assertEquals(knownSourceAnomaly(feed, { ...e, venueName: 'Another pool' }), undefined)
  assertEquals(knownSourceAnomaly(feed, { ...e, end: undefined }), undefined)
})
