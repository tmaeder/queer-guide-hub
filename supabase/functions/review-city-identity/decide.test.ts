import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { decideIdentity, nameVariants, runFailed } from './decide.ts'

const base = { classVerdict: 'settlement', labels: ['town'], coordinatesVerified: true, countryMatch: true, nameMatch: true, auditStatus: 'unresolved' }

Deno.test('clean settlement evidence settles', () => assertEquals(decideIdentity(base), 'settlement'))
Deno.test('any failed gate refuses', () => {
  for (const k of ['coordinatesVerified', 'countryMatch', 'nameMatch'] as const) assertEquals(decideIdentity({ ...base, [k]: false }), 'refused')
  assertEquals(decideIdentity({ ...base, classVerdict: 'refused' }), 'refused')
  assertEquals(decideIdentity({ ...base, classVerdict: 'locality' }), 'refused')
})
Deno.test('transport failure is undetermined, not refused', () => assertEquals(decideIdentity({ ...base, classVerdict: 'undetermined' }), 'undetermined'))
Deno.test('district label refuses only when the audit already reported a conflict', () => {
  const london = { ...base, labels: ['town', 'area of London'] }
  assertEquals(decideIdentity({ ...london, auditStatus: 'review' }), 'refused')
  assertEquals(decideIdentity({ ...london, auditStatus: 'unresolved' }), 'settlement')
})

Deno.test('name variants strip a trailing qualifier', () => {
  assertEquals(nameVariants('Ciudad Guayana (Puerto Ordaz)'), ['Ciudad Guayana (Puerto Ordaz)', 'Ciudad Guayana'])
  assertEquals(nameVariants('Whittier, Kalifornien, USA'), ['Whittier, Kalifornien, USA', 'Whittier'])
  assertEquals(nameVariants('Bad Birnbach'), ['Bad Birnbach'])
})

Deno.test('a former or historical unit never settles', () => {
  assertEquals(decideIdentity({ ...base, labels: ['administrative sector', 'former municipality'] }), 'refused')
  assertEquals(decideIdentity({ ...base, labels: ['historical county'] }), 'refused')
})

Deno.test('a ghost town or abandoned place never settles', () => {
  assertEquals(decideIdentity({ ...base, labels: ['ghost town', 'locality'] }), 'refused')
  assertEquals(decideIdentity({ ...base, labels: ['abandoned village'] }), 'refused')
})

Deno.test('a run fails only when no city could be saved', () => {
  const none = { record_failed: 0, settled: 0, refused: 0, no_identity: 0 }
  assertEquals(runFailed(none), false)
  assertEquals(runFailed({ ...none, record_failed: 2 }), true)
  assertEquals(runFailed({ ...none, record_failed: 2, refused: 1 }), false)
})
