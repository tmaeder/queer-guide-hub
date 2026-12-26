import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { mapSsuFull } from './ilga-unions.ts'

const years = (marriage: string, a: number | null, b: number | null) => {
  const r = mapSsuFull({ marriage_type: { name: marriage }, marriage_critical_date_1: a, marriage_critical_date_2: b })
  return [r.marriage_since, r.marriage_first_region_since]
}

Deno.test('keeps the first region and the whole country apart', () => {
  assertEquals(years('Yes', 2004, 2015), [2015, 2004]) // United States
  assertEquals(years('Yes', 2003, 2005), [2005, 2003]) // Canada
  assertEquals(years('Yes', 2009, 2022), [2022, 2009]) // Mexico
  assertEquals(years('Yes', 2014, 2020), [2020, 2014]) // United Kingdom
})

Deno.test('one date applies to the whole country only where marriage is open everywhere', () => {
  assertEquals(years('Yes', 2017, null), [2017, null])
  assertEquals(years('Varies', 2009, null), [null, 2009])
  assertEquals(years('No', null, null), [null, null])
})
