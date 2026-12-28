import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts'
import { rssCanonicalMatch, rssMatchedReviewStatus, rssNewsIdentity } from './rss-news-identity.ts'
import { decideCandidate, DEDUP_REGISTRY } from './dedup-engine.ts'

const url = 'https://podcasters.spotify.com/pod/show/example/episodes/Icebreaker-Ep-21-example'
const sourceId = '00000000-0000-0000-0000-000000000001'
const normalized = {
  sourceId: url,
  name: 'Icebreaker Ep 21',
  urls: [url],
  dates: { start: '2023-12-01T02:36:13.000Z' },
  metadata: { url, source_id: sourceId, published_at: '2023-12-01T02:36:13.000Z', media_type: 'podcast' },
  description: 'Short original feed excerpt; a transcript can differ',
}
const canonical = { id: 'canonical', url, source_id: sourceId, duplicate_of_id: null, archived_at: null }

Deno.test('RSS normalized receipt uses URLs/name/metadata publisher/date and exact canonical identity', () => {
  const identity = rssNewsIdentity('rss-news', url, normalized)!
  assertEquals(identity, { title: 'Icebreaker Ep 21', url, sourceId, publishedAt: '2023-12-01T02:36:13.000Z' })
  assertEquals(rssCanonicalMatch(identity, [canonical]), { id: 'canonical', ambiguous: false })
  const result = decideCandidate(DEDUP_REGISTRY.news, [
    { entity_id: 'canonical', match_type: 'rss_source_url_exact', score: .98 },
    { entity_id: 'different-episode', match_type: 'semantic', score: .999 },
  ])
  assertEquals(result.matchId, 'canonical')
  assertEquals(result.decision, 'duplicate')
})

Deno.test('exact source identity permits changed content or metadata to proceed to ordinary review', () => {
  const changed = {
    ...normalized,
    name: 'Corrected headline',
    description: 'A genuine new transcript',
    metadata: { ...normalized.metadata, published_at: '2023-12-02T02:36:13Z' },
  }
  const identity = rssNewsIdentity('rss-news', url, changed)!
  assertEquals(identity.title, 'Corrected headline')
  assertEquals(rssCanonicalMatch(identity, [canonical]).id, 'canonical')
  // No content disposition, review status or approval is output by identity.
  assertEquals(Object.keys(identity).sort(), ['publishedAt', 'sourceId', 'title', 'url'])
})

Deno.test('mismatched exact source URL, publisher, archived or duplicate targets never route', () => {
  for (
    const patch of [
      { sourceId: 'https://elsewhere.example/episode' },
      { urls: [url, 'https://elsewhere.example/episode'] },
      { metadata: { ...normalized.metadata, url: 'https://different.example/episode' } },
      { metadata: { ...normalized.metadata, source_id: 'not-a-uuid' } },
    ]
  ) {
    assertEquals(rssNewsIdentity('rss-news', url, { ...normalized, ...patch }), null)
  }
  assertEquals(rssNewsIdentity('other', url, normalized), null)
  assertEquals(rssNewsIdentity('rss-news', 'different-id', normalized), null)
  const identity = rssNewsIdentity('rss-news', url, normalized)!
  assertEquals(
    rssCanonicalMatch(identity, [{ ...canonical, source_id: 'other' }, { ...canonical, url: url + '-other' }, {
      ...canonical,
      archived_at: '2026-01-01',
    }, { ...canonical, duplicate_of_id: 'other' }]),
    { id: null, ambiguous: false },
  )
  assertEquals(rssCanonicalMatch(identity, [canonical, { ...canonical, id: 'conflict' }]), {
    id: null,
    ambiguous: true,
  })
})

Deno.test('missing publication date is not manufactured and homepages/fragment URLs do not qualify', () => {
  const result = rssNewsIdentity('rss-news', url, {
    ...normalized,
    dates: {},
    metadata: { ...normalized.metadata, published_at: null },
  })
  assertEquals(result?.publishedAt, null)
  for (const bad of ['https://publisher.example/', 'https://publisher.example/episode#part']) {
    assertEquals(
      rssNewsIdentity('rss-news', bad, {
        ...normalized,
        sourceId: bad,
        urls: [bad],
        metadata: { ...normalized.metadata, url: bad },
      }),
      null,
    )
  }
})

Deno.test('exact identity never approves a new item or removes explicit pending/rejected review', () => {
  assertEquals(rssMatchedReviewStatus('auto'), 'auto')
  assertEquals(rssMatchedReviewStatus(null), 'auto')
  assertEquals(rssMatchedReviewStatus('pending_review'), 'pending_review')
  assertEquals(rssMatchedReviewStatus('rejected'), 'rejected')
  assertEquals(rssMatchedReviewStatus('approved'), 'approved')
})
