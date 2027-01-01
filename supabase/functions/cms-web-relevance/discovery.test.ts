import { strictEqual as eq } from 'node:assert/strict'
import { check, episodePage, queryFor } from './discovery.ts'
import type { Item } from './evidence.ts'
const url = 'https://example.org/show'
const row: Item = {
  table: 'events',
  kind: 'events',
  name: 'Rainbow Club',
  city: 'Boston',
  id: 'demo',
  lease: '1',
  links: [],
  utility: false,
  discover: true,
  day: '2026-12-31',
}
const page = {
  markdown: 'Rainbow Club organises a queer community programme in Boston for LGBTQ people.',
  meta: { title: 'Rainbow Club' },
  finalUrl: url,
}
const noFeed = () => Promise.resolve('')
const none = () => Promise.resolve([])
const fail = () => Promise.reject(new Error('offline'))
const xml =
  '<rss><channel><link>https://example.org/</link><item><guid>wrong</guid><link>https://example.org/other</link></item><item><guid isPermaLink="false">episode</guid><link><![CDATA[https://example.org/show]]></link><enclosure url="https://example.org/music.mp3"/></item></channel></rss>'
Deno.test('discovery requires an independently fetched matching source', async () => {
  eq((await check(row, fail, noFeed, () => Promise.resolve([url]))).verdict, 'unavailable')
  eq((await check(row, () => Promise.resolve(page), noFeed, none)).verdict, 'missing')
  eq(
    (await check(row, () => Promise.resolve(page), noFeed, () => Promise.resolve([url]))).verdict,
    'confirmed',
  )
  eq(
    (await check(
      row,
      () => Promise.resolve({ ...page, eventDate: '2025-11-11' }),
      noFeed,
      () => Promise.resolve([url]),
    )).verdict,
    'mismatch',
  )
  eq(
    (await check(
      row,
      () => Promise.resolve({ ...page, meta: { title: 'Other venues' } }),
      noFeed,
      () => Promise.resolve([url]),
    )).verdict,
    'mismatch',
  )
})
Deno.test('import links take priority and lookup never receives a private or person query', async () => {
  eq(queryFor({ ...row, noSearch: true }), null)
  eq(queryFor({ ...row, kind: 'personalities' }), null)
  eq(queryFor({ ...row, discover: false }), null)
  let searched = false
  eq(
    (await check({ ...row, links: [url] }, () => Promise.resolve(page), noFeed, () => {
      searched = true
      return none()
    })).verdict,
    'confirmed',
  )
  eq(searched, false)
})
Deno.test('podcast GUID requires one matching episode and the live HTML page', async () => {
  eq(episodePage(xml, 'episode'), url)
  eq(episodePage(xml, 'absent'), null)
  eq(episodePage(xml.replace('/show', '/show.mp3'), 'episode'), null)
  const podcast = { ...row, kind: 'news_articles', feed: 'https://example.org/rss', guid: 'episode' }
  eq(
    (await check(podcast, () => Promise.resolve(page), () => Promise.resolve(xml), none)).verdict,
    'confirmed',
  )
  eq((await check(podcast, fail, () => Promise.resolve(xml), none)).verdict, 'unavailable')
})
Deno.test('skip unsafe and internal and cached results', async () => {
  let read = false
  const result = await check(
    row,
    () => {
      read = true
      return Promise.resolve(page)
    },
    noFeed,
    () =>
      Promise.resolve([
        'http://127.0.0.1/',
        'https://web.archive.org/archive',
        'https://queer.guide/test',
      ]),
  )
  eq(read, false)
  eq(result.verdict, 'missing')
})
Deno.test('Buzzsprout episode identifier yields a direct HTML candidate only on its own feed host', async () => {
  const { buzzsproutPage } = await import('./discovery.ts')
  const feed = new URL('https://rss.buzzsprout.com/123.rss')
  eq(buzzsproutPage(feed, 'Buzzsprout-456'), 'https://www.buzzsprout.com/123/episodes/456')
  eq(buzzsproutPage(new URL('https://example.org/123.rss'), 'Buzzsprout-456'), null)
  eq(buzzsproutPage(feed, 'Buzzsprout-456/other'), null)
})
Deno.test('feed migration requires unique exact episode title on changed GUID', () => {
  const title = 'Interview with two local activists'
  const entry = '<item><title>' + title +
    '</title><guid>migrated</guid><link>https://example.org/episode</link></item>'
  eq(episodePage(entry, 'old', title), 'https://example.org/episode')
  eq(episodePage(entry + entry, 'old', title), null)
  eq(episodePage(entry, 'old', title.slice(0, -1)), null)
})
