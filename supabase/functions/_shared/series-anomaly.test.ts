import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import type { NormalizedItem } from './source-adapter.ts'
import { flagSeriesAnomalies, overlappingSeriesSpans } from './series-anomaly.ts'

const item = (n: number, start: string, end?: string, patch: Partial<NormalizedItem> = {}): NormalizedItem => ({
  entityType: 'event', sourceId: `s${n}`, sourceName: 'feed', name: 'Natation avec H2O Genève',
  venue_name: 'Piscine du Lignon', dates: { start, end }, metadata: {}, ...patch,
})
const week = (n: number) => new Date(Date.UTC(2027, 0, 1 + 7 * n, 19, 30)).toISOString()
const seasonEnd = '2027-12-26T19:30:00Z'

Deno.test('blocks weekly dates that all run to the end of the season', () => {
  const items = [0, 1, 2, 3, 4].map((n) => item(n, week(n), seasonEnd))
  assertEquals(overlappingSeriesSpans(items).size, 5)
})

Deno.test('keeps the correct short dates of the same series', () => {
  const short = item(9, week(9), new Date(Date.parse(week(9)) + 3_600_000).toISOString())
  const items = [0, 1, 2, 3].map((n) => item(n, week(n), seasonEnd)).concat(short)
  assertEquals(overlappingSeriesSpans(items).has('s9'), false)
  assertEquals(overlappingSeriesSpans(items).size, 4)
})

Deno.test('accepts weekly parties, yearly festivals and overlapping events elsewhere', () => {
  const hours = (n: number, h: number) => new Date(Date.parse(week(n)) + h * 3_600_000).toISOString()
  assertEquals(overlappingSeriesSpans([0, 1, 2, 3, 4].map((n) => item(n, week(n), hours(n, 9)))).size, 0)
  assertEquals(overlappingSeriesSpans([0, 1, 2, 3, 4].map((n) => item(n, week(n), hours(n, 60)))).size, 0)
  assertEquals(overlappingSeriesSpans([0, 1, 2, 3, 4].map((n) => item(n, week(n)))).size, 0)
  assertEquals(
    overlappingSeriesSpans([0, 1, 2, 3, 4].map((n) => item(n, week(n), seasonEnd, { venue_name: `Venue ${n}` }))).size, 0)
  assertEquals(
    overlappingSeriesSpans([0, 1, 2, 3, 4].map((n) => item(n, week(n), seasonEnd, { name: '' }))).size, 0)
})

Deno.test('two overlapping spans are not enough evidence', () => {
  assertEquals(overlappingSeriesSpans([0, 1, 2].map((n) => item(n, week(n), seasonEnd))).size, 0)
})

Deno.test('adds one code and keeps earlier contract findings', () => {
  const items = [0, 1, 2, 3].map((n) =>
    item(n, week(n), seasonEnd, { metadata: { keep: 1, source_contract: { version: 1, errors: ['E_X'], warnings: ['W_Y'] } } }))
  assertEquals(flagSeriesAnomalies('feed', items), 4)
  assertEquals(items[0].metadata, {
    keep: 1, source_contract: { version: 1, errors: ['E_X', 'E_SERIES_OVERLAPPING_SPANS'], warnings: ['W_Y'] },
  })
})
