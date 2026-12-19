import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts'
import { publisherArticleUrl, withPublisherUrls } from './publisher-url.ts'

Deno.test('unwraps a Bing News redirect to the publisher article', () => {
  assertEquals(
    publisherArticleUrl('https://www.bing.com/news/apiclick.aspx?ref=FexRss&url=https%3a%2f%2fwww.advocate.com%2fnews%2fx&c=1'),
    'https://www.advocate.com/news/x',
  )
})

Deno.test('drops aggregator links that carry no publisher URL', () => {
  assertEquals(publisherArticleUrl('https://news.google.com/rss/articles/CBMiW0FVX3lxTFBL?oc=5'), null)
  assertEquals(publisherArticleUrl('https://us.headtopics.com/news/x-83467794'), null)
  assertEquals(publisherArticleUrl('https://headtopics.com/news/x'), null)
  assertEquals(publisherArticleUrl('https://www.bing.com/news/apiclick.aspx?url=https%3a%2f%2fwww.msn.com%2fen-us%2fnews%2fx'), null)
})

Deno.test('keeps publisher links and items without a url', () => {
  assertEquals(publisherArticleUrl('https://www.thepinknews.com/2026/12/19/x/'), 'https://www.thepinknews.com/2026/12/19/x/')
  const r = withPublisherUrls([
    { url: 'https://news.google.com/rss/articles/abc' },
    { url: 'https://www.queerty.com/x' },
    { title: 'no url' },
  ])
  assertEquals(r.dropped, 1)
  assertEquals(r.items.map(i => i.url ?? null), ['https://www.queerty.com/x', null])
})
