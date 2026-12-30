import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { gaycitiesStagingBounds, gaycitiesDateReversed, gaycitiesCalendarRuleValue } from './gaycities-time-validation.ts'
import { prideScheduleWarnings } from './pride-rules.ts'

Deno.test('only exact real GayCities typed staging uses per-bound date precision', () => {
  const start = { precision: 'minute', local_day: '2027-06-12', wall: '2027-06-12T11:30:00', iso: '2027-06-12T16:30:00.000Z' }
  const end = { precision: 'day', local_day: '2027-06-12', wall: null, iso: '2027-06-12T00:00:00.000Z' }
  const norm = { start_date: start.iso, end_date: end.iso, metadata: { gaycities_time_contract: {
    version: 'gaycities-bound-time:v1', source_id: '123', start, end,
  } } }
  const typed = gaycitiesStagingBounds('gaycities','123',norm)
  if (!typed || typed === 'invalid' || !typed.end) throw new Error('typed contract missing')
  assertEquals(gaycitiesDateReversed(typed.start, typed.end), false)
  assertEquals(gaycitiesCalendarRuleValue(typed.start), '2027-06-12T11:30:00Z')
  assertEquals(gaycitiesCalendarRuleValue(typed.end), '2027-06-12')
  assertEquals(prideScheduleWarnings({eventType:'pride',startStr:gaycitiesCalendarRuleValue(typed.start),endStr:gaycitiesCalendarRuleValue(typed.end)}), [])
  assertEquals(gaycitiesStagingBounds('gaycities','124',norm), 'invalid')
  assertEquals(gaycitiesStagingBounds('gaycities','gc-edge',norm), null)
  assertEquals(gaycitiesStagingBounds('other','123',norm), null)
  assertEquals(gaycitiesStagingBounds('gaycities','123',{...norm,start_date:'wrong'}), 'invalid')
  assertEquals(gaycitiesDateReversed(typed.start,{...typed.end,local_day:'2027-06-11'}), true)
  assertEquals(gaycitiesDateReversed(typed.start,{...typed.start}), true)
})
