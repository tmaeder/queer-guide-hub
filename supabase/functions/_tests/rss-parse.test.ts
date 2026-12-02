import { assertEquals } from 'jsr:@std/assert'
import { parseRssItems, parseItunesDuration, rssBatchLimits, rssRemainingItems } from '../source-rss-news/rss-parse.ts'

Deno.test('RSS invocation limits bound legacy requests and remaining parse work', () => {
  assertEquals(rssBatchLimits(undefined, undefined), { maxFeeds: 1, maxArticles: 20 })
  assertEquals(rssBatchLimits(15, 100), { maxFeeds: 1, maxArticles: 20 })
  assertEquals(rssBatchLimits(Infinity, 'invalid'), { maxFeeds: 1, maxArticles: 20 })
  assertEquals(rssBatchLimits(-1, 0), { maxFeeds: 1, maxArticles: 1 })
  assertEquals(rssBatchLimits('2.9', '10'), { maxFeeds: 1, maxArticles: 10 })
  assertEquals(rssRemainingItems(20, 15), 5)
  assertEquals(rssRemainingItems(20, 20), 0)
  assertEquals(rssRemainingItems(20, 25), 0)
})

const PODCAST_ITEM = `<rss><channel>
<item>
  <title>Ep 12: Queer History Now</title>
  <link>https://pod.example/ep12</link>
  <itunes:summary>A conversation about LGBTQ+ archives and oral history.</itunes:summary>
  <pubDate>Mon, 23 Jun 2026 08:00:00 +0000</pubDate>
  <itunes:author>Jane Host</itunes:author>
  <itunes:duration>1:02:30</itunes:duration>
  <itunes:image href="https://pod.example/art.jpg"/>
  <enclosure url="https://cdn.example/ep12.mp3?aid=rss&amp;feed=X" length="42" type="audio/mpeg"/>
</item>
</channel></rss>`

const NEWS_ITEM = `<rss><channel>
<item>
  <title>Council passes equality ordinance</title>
  <link>https://news.example/story</link>
  <description>The measure protects LGBTQ+ residents.</description>
  <pubDate>Mon, 23 Jun 2026 08:00:00 +0000</pubDate>
  <enclosure url="https://news.example/photo.jpg" type="image/jpeg"/>
</item>
</channel></rss>`

Deno.test('RSS text budget admits complete entries before expensive cleanup', () => {
  const article = '<item><title>Headline</title><link>https://example.com/story</link><description><![CDATA[<p>Complete article body.</p>]]></description></item>'
  const xml = `<rss><channel>${article.repeat(20)}</channel></rss>`
  const items = parseRssItems(xml, false, 20, 60)
  assertEquals(items.length, 2)
  assertEquals(items.map(item => item.content), ['Complete article body.', 'Complete article body.'])
  assertEquals(parseRssItems(xml, false, 20, 1).length, 1)
})

Deno.test('RSS invocation budget stops actual parsing at twenty items', () => {
  const item = NEWS_ITEM.match(/<item>[\s\S]*?<\/item>/)![0]
  const feed = `<rss><channel>${item.repeat(100)}</channel></rss>`
  let accumulated = 0
  const counts = []
  for (let source = 0; source < 4; source++) {
    const items = parseRssItems(feed, false, rssRemainingItems(20, accumulated))
    counts.push(items.length)
    accumulated += items.length
  }
  assertEquals(counts, [20, 0, 0, 0])
  assertEquals(accumulated, 20)
})

Deno.test('parseRssItems — podcast mode extracts audio + duration + media_type', () => {
  const [item] = parseRssItems(PODCAST_ITEM, true)
  assertEquals(item.media_type, 'podcast')
  assertEquals(item.audio_url, 'https://cdn.example/ep12.mp3?aid=rss&feed=X') // &amp; decoded
  assertEquals(item.duration_seconds, 3750) // 1h 2m 30s
  assertEquals(item.image_url, 'https://pod.example/art.jpg')
  // show notes carried into content so the non-empty-content guard passes
  assertEquals((item.content as string).length > 0, true)
})

Deno.test('parseRssItems — podcast item with no audio enclosure is skipped', () => {
  const noAudio = PODCAST_ITEM.replace(/<enclosure[^>]*>/, '')
  assertEquals(parseRssItems(noAudio, true).length, 0)
})

Deno.test('parseRssItems — news mode does not set audio fields (no regression)', () => {
  const [item] = parseRssItems(NEWS_ITEM, false)
  assertEquals(item.media_type, undefined)
  assertEquals(item.audio_url, undefined)
  assertEquals(item.image_url, 'https://news.example/photo.jpg')
})

Deno.test('parseItunesDuration — formats', () => {
  assertEquals(parseItunesDuration('1:02:30'), 3750)
  assertEquals(parseItunesDuration('45:00'), 2700)
  assertEquals(parseItunesDuration('600'), 600)
  assertEquals(parseItunesDuration(null), null)
  assertEquals(parseItunesDuration('garbage'), null)
})

Deno.test('parseRssItems — truncated feed keeps complete items, drops the cut one', () => {
  // Simulates the byte-capped read of an oversized feed: the stream ends
  // mid-<item>. Complete leading items must parse; the partial block drops.
  const full = NEWS_ITEM.replace('</item>\n</channel></rss>', `</item>
<item>
  <title>Second complete story</title>
  <link>https://news.example/story2</link>
  <description>Also complete.</description>
</item>
<item>
  <title>Cut off mid-descr`)
  const items = parseRssItems(full, false)
  assertEquals(items.length, 2)
  assertEquals(items[1].url, 'https://news.example/story2')
})
