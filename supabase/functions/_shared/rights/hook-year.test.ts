import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { hookWithCurrentLegalYear as check } from './hook-year.ts'

const unions = (value: Record<string, unknown>) => ({ lgbti_same_sex_unions: JSON.stringify(value) })
const switzerland = unions({ marriage: 'Yes', marriage_since: 2022, civil_union: 'Yes', civil_union_since: 2007 })

Deno.test('Switzerland: 2021 was the vote, the law applies since 1 July 2022', () => {
  assertEquals(check('Same-sex marriage legal since 2021', switzerland), 'Same-sex marriage legal since 2022')
  assertEquals(check('Same-sex marriage legal since 2022', switzerland), 'Same-sex marriage legal since 2022')
  // Naming the vote is correct and must not become a 2022 vote.
  const vote = 'Marriage for all approved in a 2021 referendum'
  assertEquals(check(vote, switzerland), vote)
})

Deno.test('Each right is compared with its own year', () => {
  assertEquals(check('Same-sex unions recognized since 2021', switzerland), 'Same-sex unions recognized since 2007')
  const law = (decrim_year_1: number, decrim_year_2: number | null = null, legal = true) =>
    ({ lgbti_criminalization: { legal, decrim_year_1, decrim_year_2 } })
  assertEquals(check('Same-sex activity legal since 1990', law(2024)), 'Same-sex activity legal since 2024')
  assertEquals(check('Same-sex activity legal since 1968', law(1968, 1969)), 'Same-sex activity legal since 1968')
  // First region is not the whole country (Mexico).
  assertEquals(check('Same-sex marriage legal since 2009',
    unions({ marriage: 'Yes', marriage_since: 2022, marriage_first_region_since: 2009 })), 'Same-sex marriage legal since 2022')
})

Deno.test('A legal year the data cannot confirm removes the hook', () => {
  assertEquals(check('Same-sex activity legal since 1962', { lgbti_criminalization: { legal: true, decrim_year_1: 0 } }), null)
  assertEquals(check('Same-sex activity legal since 1962', { lgbti_criminalization: { legal: false, decrim_year_1: 1962 } }), null)
  assertEquals(check('Same-sex marriage legal since 2021', {}), null)
  assertEquals(check('Same-sex marriage legalised in 2021', switzerland), null)
  assertEquals(check('Marriage and civil unions since 2021', switzerland), null)
  assertEquals(check('Marriage since 2021, civil unions since 2007', switzerland), null)
})

Deno.test('Hooks without a legal year stay as they are', () => {
  for (const hook of ['Tirana Pride since 2011', 'Moscow Pride banned since 2012', 'Same-sex marriage is legal']) {
    assertEquals(check(hook, {}), hook)
  }
  assertEquals(check(null, {}), null)
  assertEquals(check('  ', {}), null)
})
