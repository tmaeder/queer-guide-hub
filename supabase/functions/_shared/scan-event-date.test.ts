import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import {
  applyDate,
  nextOccurrences,
  printedWeekday,
  resolveScannedDate,
  settleByWeekday,
} from './scan-event-date.ts'

const now = new Date('2026-12-28T10:00:00Z')
const run = (start: unknown, dateText: string, source = dateText, end: unknown = null) =>
  resolveScannedDate({ start, end, dateText, source, now })

Deno.test('a year the model made up is dropped and asked for', () => {
  const r = run('2024-01-15T22:00:00', 'Fr 15. Januar, 22 Uhr')
  assertEquals(r.start, null)
  assertEquals(r.question?.missing, ['year'])
  assertEquals(r.question?.occurrences, ['2027-01-15', '2028-01-15'])
  assertEquals(r.question?.weekday, 5)
  assertEquals(r.question?.time, '22:00')
})

Deno.test('a made-up year inside date_text does not count as printed', () => {
  assertEquals(run('2024-01-15T22:00', '15 January 2024, 22:00', '15 JANUARY 22:00').question?.missing, ['year'])
})

Deno.test('the placeholder year is asked for', () => {
  assertEquals(run('XXXX-01-15T22:00', '15.01. 22:00').question?.missing, ['year'])
  assertEquals(run('01-15T22:00', '15.01. 22:00').question?.missing, ['year'])
})

Deno.test('a printed year is kept, also a past one', () => {
  assertEquals(run('2027-01-15T22:00:00', '15.01.2027, 22:00'), { start: '2027-01-15T22:00', end: null, question: null })
  assertEquals(run('2027-01-15T22:00', '15.01.27 22 Uhr').question, null)
  assertEquals(run('2024-01-15T22:00', '15 January 2024 10pm').start, '2024-01-15T22:00')
})

Deno.test('a clock time is not a two-digit year', () => {
  assertEquals(run('2022-01-15T22:00', '15.01.22 Uhr').question?.missing, ['year'])
  assertEquals(run('2022-01-15T22:00', '15.01.22:00').question?.missing, ['year'])
})

Deno.test('a year elsewhere counts only for an upcoming date on the printed weekday', () => {
  assertEquals(run('2027-01-15T22:00', 'Fr 15.01. 22:00', 'Programm 2027\nFr 15.01. 22:00').question, null)
  // Season heading 2026, January date: the model picked the wrong year.
  assertEquals(run('2026-01-15T22:00', 'Fr 15.01. 22:00', 'Programm 2026\nFr 15.01. 22:00').question?.missing, ['year'])
  assertEquals(run('2027-01-15T22:00', 'Mo 15.01. 22:00', 'Programm 2027\nMo 15.01. 22:00').question?.missing, ['year'])
  assertEquals(run('2027-01-15T22:00', '15.01. 22:00', '15.01. 22:00 © 2027 Club').question?.missing, ['year'])
})

Deno.test('no day means the whole date is asked for', () => {
  assertEquals(run(null, '').question?.missing, ['date', 'time'])
  assertEquals(run('2027-01-01', 'Januar 2027', 'Januar 2027, 1 Freigetränk').question?.missing, ['date', 'time'])
  assertEquals(run('2027-02-30', '30.02.2027').question?.missing, ['date', 'time'])
})

Deno.test('a missing time is asked for, not stored as midnight', () => {
  const r = run('2027-01-15T00:00:00', '15.01.2027')
  assertEquals(r.start, '2027-01-15')
  assertEquals(r.question?.missing, ['time'])
  assertEquals(run('2027-01-15T20:00', '15.01.2027').question?.missing, ['time'])
  assertEquals(run('2027-01-15T00:00', '15.01.2027 00:00').question, null)
})

Deno.test('multi-day events need no time', () => {
  const r = run('2027-07-02', '2.–4. Juli 2027', undefined, '2027-07-04')
  assertEquals(r, { start: '2027-07-02', end: '2027-07-04', question: null })
})

Deno.test('the end follows the answered year, over New Year too', () => {
  const q = run('XXXX-12-31T22:00', 'Do 31.12. 22:00 - 06:00', undefined, 'XXXX-01-01T06:00').question!
  assertEquals(q.occurrences[0], '2026-12-31')
  assertEquals(applyDate(q, '2026-12-31'), { start: '2026-12-31T22:00', end: '2027-01-01T06:00' })
})

Deno.test('29 February only falls in leap years', () => {
  assertEquals(nextOccurrences('02-29', now), ['2028-02-29', '2032-02-29'])
})

Deno.test('weekdays are read only when exactly one is named', () => {
  assertEquals(printedWeekday('Friday, Jan 15'), 5)
  assertEquals(printedWeekday('Sa. 16.01.'), 6)
  assertEquals(printedWeekday('vendredi 15 janvier'), 5)
  assertEquals(printedWeekday('Fri 15 - Sat 16 Jan'), null)
  assertEquals(printedWeekday('15 March'), null)
})

Deno.test('an unattended scan settles the year only by weekday', () => {
  assertEquals(settleByWeekday(run('XXXX-01-15T22:00', 'Fr 15.01. 22:00').question!)?.start, '2027-01-15T22:00')
  assertEquals(settleByWeekday(run('XXXX-01-15T22:00', '15.01. 22:00').question!), null)
  assertEquals(settleByWeekday(run('XXXX-01-15T22:00', 'Mo 15.01. 22:00').question!), null)
})

Deno.test('the scan prompt forbids guessing a year', async () => {
  const src = await Deno.readTextFile(new URL('../analyze-flyer/index.ts', import.meta.url))
  assertEquals(/use current year/i.test(src), false)
  assertEquals(src.includes('NEVER guess a year'), true)
})
