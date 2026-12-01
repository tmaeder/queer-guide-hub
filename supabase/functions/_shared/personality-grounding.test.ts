import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import {
  fieldShapeOk,
  groundingVerdict,
  hasLgbtqTerm,
  htmlToText,
  pageNamesPerson,
  quoteInSource,
  usableSourceUrl,
} from './personality-grounding.ts'

// Shaped like a real Wikipedia plain-text extract (curly quotes, en dash, line breaks).
const SOURCE = `Gertrude Elizabeth Blood (3 May 1857 – 1911) was an Irish-born
journalist and editor. In later life she lived with the writer “Mary Smith”, and
historians have described her as a lesbian icon of the late Victorian period.
She also worked as a drama critic for The Saturday Review.`

Deno.test('quote present verbatim despite whitespace, case and quote style', () => {
  assert(quoteInSource('was an Irish-born journalist and editor', SOURCE))
  assert(quoteInSource('with the writer "Mary Smith"', SOURCE))
  assert(quoteInSource('Blood (3 May 1857 - 1911)', SOURCE))
})

Deno.test('a paraphrase is not a quote', () => {
  assert(!quoteInSource('was an Irish journalist and newspaper editor', SOURCE))
  assert(!quoteInSource('editor', SOURCE), 'too short to count as a quote')
  assert(!quoteInSource(42, SOURCE))
})

Deno.test('ordinary field grounds on a verbatim quote', () => {
  assertEquals(groundingVerdict('profession', ['worked as a drama critic for The Saturday Review'], SOURCE), { ok: true })
})

Deno.test('every quote must be in the source, not just one', () => {
  assertEquals(
    groundingVerdict('bio', ['was an Irish-born journalist', 'won the Nobel Prize in 1901'], SOURCE),
    { ok: false, reason: 'quote_not_in_source' },
  )
})

Deno.test('community fields need an explicit LGBTQ+ term in a quote', () => {
  assertEquals(groundingVerdict('lgbti_details', ['described her as a lesbian icon'], SOURCE), { ok: true })
  assertEquals(
    groundingVerdict('lgbti_connection', ['In later life she lived with the writer'], SOURCE),
    { ok: false, reason: 'no_explicit_lgbtq_term' },
  )
  assertEquals(groundingVerdict('lgbti_details', [], SOURCE), { ok: false, reason: 'no_quote' })
})

Deno.test('LGBTQ term match is explicit, never incidental', () => {
  assert(hasLgbtqTerm('she is a trans woman and activist'))
  assert(hasLgbtqTerm('performed at Pride march events'))
  assert(!hasLgbtqTerm('completed a transfer to Celtic'))
  assert(!hasLgbtqTerm('took great pride in his work'))
  assert(!hasLgbtqTerm('came out with a new album in 2004'))
})

Deno.test('publication shape rules mirror the gate', () => {
  assert(!fieldShapeOk('description', 'too short'))
  assert(fieldShapeOk('description', 'x'.repeat(150)))
  assert(!fieldShapeOk('description', 'x'.repeat(241)))
  assert(fieldShapeOk('lgbti_details', 'y'.repeat(80)))
  assert(fieldShapeOk('lgbti_connection', 'representation'))
  assert(!fieldShapeOk('lgbti_connection', 'unclear'))
})

Deno.test('identity on a non-wiki page needs name and known birth year', () => {
  assert(pageNamesPerson(SOURCE, 'Gertrude Elizabeth Blood', '1857-05-03'))
  assert(!pageNamesPerson(SOURCE, 'Gertrude Elizabeth Blood', '1860-01-01'))
  assert(!pageNamesPerson(SOURCE, 'Mary Jones', null))
})

Deno.test('link hubs and non-https sources are skipped', () => {
  assert(usableSourceUrl('https://en.wikipedia.org/wiki/Tom_Aspell'))
  assert(!usableSourceUrl('http://example.com/a'))
  assert(!usableSourceUrl('https://www.instagram.com/someone/'))
  assert(!usableSourceUrl('https://linktr.ee/someone'))
})

Deno.test('html is reduced to text with its title', () => {
  const { title, text } = htmlToText('<html><head><title>Jimmy &amp; Co</title><script>x()</script></head><body><p>Jimmy is a gay musician.</p></body></html>')
  assertEquals(title, 'Jimmy & Co')
  assert(text.includes('Jimmy is a gay musician.'))
  assert(!text.includes('x()'))
})
