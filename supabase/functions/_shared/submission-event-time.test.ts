import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import {
  isNaiveDateTime,
  isValidTimeZone,
  localizeSubmissionTimes,
  zonedWallTimeToUtc,
} from './submission-event-time.ts'

Deno.test('naive: only date-times without an offset', () => {
  assertEquals(isNaiveDateTime('2027-01-15T22:00:00'), true)
  assertEquals(isNaiveDateTime('2027-01-15T22:00'), true)
  assertEquals(isNaiveDateTime('2027-01-15 22:00:00'), true)
  assertEquals(isNaiveDateTime('2027-01-15T22:00:00Z'), false)
  assertEquals(isNaiveDateTime('2027-01-15T22:00:00+01:00'), false)
  assertEquals(isNaiveDateTime('2027-01-15'), false)
  assertEquals(isNaiveDateTime(null), false)
})

Deno.test('time zone must be a known IANA zone', () => {
  assertEquals(isValidTimeZone('Europe/Berlin'), true)
  assertEquals(isValidTimeZone('UTC'), false)
  assertEquals(isValidTimeZone('Europe/Nowhere'), false)
  assertEquals(isValidTimeZone(''), false)
})

Deno.test('Berlin winter is UTC+1, summer UTC+2', () => {
  assertEquals(zonedWallTimeToUtc('2027-01-15T22:00:00', 'Europe/Berlin'), '2027-01-15T21:00:00.000Z')
  assertEquals(zonedWallTimeToUtc('2026-06-26T22:00:00', 'Europe/Berlin'), '2026-06-26T20:00:00.000Z')
})

Deno.test('the day DST starts and ends', () => {
  // 2027-03-28: Berlin moves to +2 at 02:00 local.
  assertEquals(zonedWallTimeToUtc('2027-03-28T01:00:00', 'Europe/Berlin'), '2027-03-28T00:00:00.000Z')
  assertEquals(zonedWallTimeToUtc('2027-03-28T22:00:00', 'Europe/Berlin'), '2027-03-28T20:00:00.000Z')
  // 2026-10-25: back to +1 at 03:00 local.
  assertEquals(zonedWallTimeToUtc('2026-10-25T22:00:00', 'Europe/Berlin'), '2026-10-25T21:00:00.000Z')
})

Deno.test('24:00 is midnight at the end of the day', () => {
  assertEquals(zonedWallTimeToUtc('2026-06-26T24:00:00', 'Europe/Berlin'), '2026-06-26T22:00:00.000Z')
  assertEquals(zonedWallTimeToUtc('2026-06-26T24:30:00', 'Europe/Berlin'), null)
})

Deno.test('west of UTC', () => {
  assertEquals(zonedWallTimeToUtc('2027-01-15T22:00:00', 'America/New_York'), '2027-01-16T03:00:00.000Z')
})

Deno.test('localize rewrites naive times and records the zone', () => {
  const out = localizeSubmissionTimes(
    { start_date: '2027-01-15T22:00:00', end_date: '2027-01-16T05:00:00', title: 'x' },
    'Europe/Berlin',
  )
  assertEquals(out, {
    start_date: '2027-01-15T21:00:00.000Z',
    end_date: '2027-01-16T04:00:00.000Z',
    timezone: 'Europe/Berlin',
  })
})

Deno.test('localize leaves times that already carry an offset', () => {
  assertEquals(
    localizeSubmissionTimes({ start_date: '2026-06-25T21:00:00+02:00' }, 'Europe/Berlin'),
    null,
  )
})

Deno.test('localize does nothing without a valid zone', () => {
  assertEquals(localizeSubmissionTimes({ start_date: '2027-01-15T22:00:00' }, 'nope'), null)
})
