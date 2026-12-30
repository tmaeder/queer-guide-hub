import { type Candidate, officialSource, verdict } from './assess.ts'

const item: Candidate = { entity_id: 'local', kind: 'venue', name: 'Meeting Point',
  city: 'Bern', revision: 1, modified: '', website: 'https://example.org' }
const quote = 'Weekly queer youth group every Friday'
const page = 'Meeting Point, Bern. ' + quote
const evidence = { same_entity: true, conflict: false, quote, basis: 'series' }
function expect(actual: unknown, expected: unknown) {
  if (actual !== expected) throw Error(String(actual) + ' expected ' + String(expected))
}
Deno.test('supports an explicit recurring programme with a verbatim excerpt', () => {
  expect(verdict(item, page, evidence).verdict, 'supported')
})
Deno.test('no unsupported citations, ambiguous identity, or generic friendliness', () => {
  for (const change of [{ quote: 'queer nightlife' }, { same_entity: false }, { conflict: true },
    { basis: 'unknown' }, { quote: 'LGBTQ friendly' }]) {
    expect(verdict(item, page + ' LGBTQ friendly', { ...evidence, ...change }).verdict, 'review')
  }
  expect(verdict({ ...item, city: 'Basel' }, page, evidence).verdict, 'review')
})
Deno.test('unrelated association stays hidden', () => {
  expect(verdict(item, 'Meeting Point, Bern. Football club', { ...evidence, basis: 'irrelevant' }).verdict, 'unsupported')
})
Deno.test('exclude private links and remove tracking', () => {
  expect(officialSource('https://localhost/'), null)
  expect(officialSource('https://127.0.0.1/'), null)
  expect(officialSource('https://example.org/?x=1#abc'), 'https://example.org/')
})
