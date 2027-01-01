import { rejects, strictEqual as eq } from 'node:assert/strict'
import { failureCode, publisherFeed, retry } from './retry.ts'
import type { Item } from './evidence.ts'
const item: Item = {
  kind: 'events',
  table: 'events',
  name: 'Rainbow Assembly',
  city: 'Boston',
  day: '2024-03-12',
  links: ['https://example.org/old'],
  alternatives: ['https://example.com/new'],
  discover: true,
  id: '1',
  lease: 'a',
  utility: false,
}
const page = {
  meta: { title: item.name },
  finalUrl: 'https://example.com/new',
  markdown: 'Rainbow Assembly celebrates queer arts in Boston with a programme of local performances.',
}
const none = () => Promise.resolve([])
const noFeed = () => Promise.resolve('')
Deno.test('only accept substitute with matching date title city and queer evidence', async () => {
  for (const date of [undefined, '2024-03-13', '2024-03-12']) {
    const result = await retry(
      item,
      (u) => {
        if (u.pathname === '/old') throw Error('upstream 404')
        return Promise.resolve({ ...page, eventDate: date })
      },
      noFeed,
      none,
    )
    eq(result.reason, 'http_404')
    eq(result.verdict, date === item.day ? 'confirmed' : 'unavailable')
  }
})
Deno.test('held names never go to lookup', async () => {
  let calls = 0
  await retry(
    { ...item, noSearch: true },
    () => {
      throw Error('failure')
    },
    noFeed,
    () => {
      calls++
      return Promise.resolve([])
    },
  )
  eq(calls, 0)
})
Deno.test('accept text/xml after reviewed feed migration', async () => {
  const res = await publisherFeed(
    new URL('https://feeds.megaphone.fm/old'),
    (u) =>
      Promise.resolve(
        String(u).endsWith('old')
          ? Response.redirect('https://feeds.libsyn.com/123/rss')
          : new Response('<rss/>', { headers: { 'Content-Type': 'text/xml; charset=utf-8' } }),
      ),
  )
  eq(res, '<rss/>')
})
Deno.test('reject untrusted feed redirects before second request', async () => {
  let calls = 0
  await rejects(() =>
    publisherFeed(new URL('https://feeds.megaphone.fm/old'), () => {
      calls++
      return Promise.resolve(Response.redirect('https://example.org/rss'))
    })
  )
  eq(calls, 1)
  eq(failureCode(new Error('upstream 410')), 'http_410')
  eq(failureCode(new Error('upstream 403')), 'http_403')
})
