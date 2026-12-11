import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { sameNightDuplicates } from './scan-event-duplicates.ts'

// The June 2026 case: a scanned 2026 night and same-title editions from 2025.
const past = { id: '2025', start_date: '2025-07-27T14:00:00+00:00' }
const sameNight = { id: 'same', start_date: '2026-06-28T14:00:00+00:00' }
const nextWeek = { id: 'next', start_date: '2026-07-05T14:00:00+00:00' }

Deno.test('a past edition of a recurring night is not a duplicate', () => {
  assertEquals(sameNightDuplicates([past, nextWeek], '2026-06-28T16:00:00'), [])
})

Deno.test('the same night is kept, even with an unknown offset', () => {
  assertEquals(sameNightDuplicates([past, sameNight, nextWeek], '2026-06-28T16:00:00'), [sameNight])
})

Deno.test('a candidate with no date is dropped when the scan has one', () => {
  assertEquals(sameNightDuplicates([{ id: 'x', start_date: null }], '2026-06-28T16:00:00'), [])
})

Deno.test('without a scanned date nothing is filtered', () => {
  assertEquals(sameNightDuplicates([past, sameNight], undefined), [past, sameNight])
  assertEquals(sameNightDuplicates([past, sameNight], 'soon'), [past, sameNight])
})
