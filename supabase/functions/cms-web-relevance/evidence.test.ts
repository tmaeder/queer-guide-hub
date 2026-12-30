import { strictEqual as assertEquals } from 'node:assert/strict'
import { assess, external, type Item, verify } from './evidence.ts'
const url = new URL('https://example.org/program')
const item: Item = {
  name: 'River Arts',
  kind: 'events',
  city: 'Berlin',
  id: 'test',
  table: 'events',
  lease: '1',
  links: [url.href],
  utility: false,
}
const page = {
  finalUrl: url.href,
  meta: { title: 'River Arts' },
  markdown: 'River Arts organises a queer community programme in Berlin for LGBTQ people and allies.',
}
for (
  const kind of [
    'events',
    'tour',
    'retreat',
    'cruise',
    'festivals',
    'organizations',
    'cms_landmarks',
    'guides',
    'milestones',
    'personalities',
    'marketplace_listings',
    'news_articles',
    'unified_tags',
  ]
) {
  Deno.test(kind + ' requires evidence and the correct subject', () => {
    const row = { ...item, kind }
    assertEquals(assess(row, page, url).verdict, 'confirmed')
    assertEquals(assess({ ...row, name: 'Unrelated Name' }, page, url).verdict, 'mismatch')
    assertEquals(
      assess(row, {
        ...page,
        markdown:
          'River Arts organises a community programme in Berlin for new and returning customers.',
      }, url).verdict,
      'unclear',
    )
  })
}
Deno.test('URLs exclude unsafe targets, credentials, internal pages and state changes', () => {
  for (
    const link of [
      'http://localhost',
      'http://127.0.0.1',
      'https://queer.guide/',
      'https://abc.example.org/?token=secret',
      'https://x:y@example.org',
      'https://x.internal',
      'https://foo.org/unsubscribe',
    ]
  ) assertEquals(external(link), null)
  assertEquals(external('http://example.org/?p=7&utm_campaign=test')?.href, 'https://example.org/?p=7')
})
Deno.test('No confirmation on wrong city, redirect, navigation, denial or attribution of identity', () => {
  assertEquals(assess({ ...item, city: 'Paris' }, page, url).verdict, 'mismatch')
  assertEquals(assess(item, { ...page, finalUrl: 'https://example.net/' }, url).verdict, 'mismatch')
  assertEquals(
    assess(item, {
      ...page,
      markdown:
        'River Arts [website](https://other.org/queer) hosts a theatre festival in Berlin with classical music.',
    }, url).verdict,
    'unclear',
  )
  assertEquals(
    assess(item, {
      ...page,
      markdown: 'River Arts is not a queer festival in Berlin and has no other special programme.',
    }, url).verdict,
    'unclear',
  )
  assertEquals(
    assess({ ...item, kind: 'personalities' }, {
      ...page,
      markdown: 'River Arts is gay according to one source in Berlin but the rumour is unconfirmed.',
    }, url).verdict,
    'unclear',
  )
})
Deno.test('Failures are retriable and alternate sources checked', async () => {
  const down = () => {
    throw Error('network')
  }
  assertEquals((await verify(item, down)).verdict, 'unavailable')
  const result = await verify(
    { ...item, links: ['https://offline.net/', url.href] },
    (u) => u.hostname === 'offline.net' ? down() : Promise.resolve(page),
  )
  assertEquals(result.verdict, 'confirmed')
  assertEquals(result.excerpt, page.markdown)
})

Deno.test('venue, author and third-party biographies do not establish subject relevance', () => {
  for (
    const [kind, markdown] of [
      ['events', 'The local gay bar hosts River Arts in Berlin on Friday with tickets available now.'],
      [
        'news_articles',
        'By Alex, an LGBTQ activist in Berlin. This article covers developments in ticket pricing.',
      ],
      [
        'personalities',
        'Berlin queer activists mentioned River Arts as one of the acts they saw in concert.',
      ],
    ]
  ) assertEquals(assess({ ...item, kind }, { ...page, markdown }, url).verdict, 'unclear')
})
