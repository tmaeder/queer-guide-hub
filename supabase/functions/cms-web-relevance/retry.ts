import { check, pageUrl } from './discovery.ts'
import { external, type Item, type Page } from './evidence.ts'

const feedHosts = new Set([
  'rss.buzzsprout.com',
  'rss.pdrl.fm',
  'feeds.megaphone.fm',
  'feeds.libsyn.com',
  'rss.libsyn.com',
  'feeds.simplecast.com',
  'rss.art19.com',
  'www.omnycontent.com',
  'feeds.transistor.fm',
])
export function knownFeed(url: URL) {
  return url.protocol === 'https:' && feedHosts.has(url.hostname) && !!external(url.href)
}

// Follow publisher migrations only between reviewed RSS hosts. Never fetch enclosures.
export async function publisherFeed(start: URL, request = fetch) {
  const signal = AbortSignal.timeout(14000)
  let url = start
  for (let hop = 0; hop < 5; hop++) {
    if (!knownFeed(url)) throw Error('feed_redirect')
    const res = await request(url, {
      signal,
      redirect: 'manual',
      headers: { 'Cache-Control': 'no-cache', 'User-Agent': 'QueerGuide-CMS/1.0 (https://queer.guide)' },
    })
    const next = res.headers.get('location')
    if (res.status >= 300 && res.status < 400 && next) {
      await res.body?.cancel()
      url = new URL(next, url)
      continue
    }
    if (
      !res.ok || !res.body ||
      !/^(text\/xml|application\/(rss\+xml|atom\+xml|xml)|text\/plain)\b/i.test(
        res.headers.get('content-type') ?? '',
      )
    ) {
      await res.body?.cancel()
      throw Error(res.ok ? 'feed_type' : 'http_' + res.status)
    }
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let xml = '', size = 0
    try {
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > 6000000) throw Error('feed_size')
        xml += decoder.decode(value, { stream: true })
      }
      return xml + decoder.decode()
    } finally {
      await reader.cancel().catch(() => {})
    }
  }
  throw Error('feed_redirect')
}

export function failureCode(error: unknown) {
  const msg = error instanceof Error ? error.message : ''
  const status = msg.match(/^(?:upstream |http_)([45]\d\d)$/)
  if (status) return 'http_' + status[1]
  if (/^feed_(type|size|redirect)$/.test(msg)) return msg
  if (/timeout|timed out|abort/i.test(msg)) return 'timeout'
  if (/host|redirect/i.test(msg)) return 'redirect_rejected'
  if (/too large/i.test(msg)) return 'size_limit'
  if (/content-type/i.test(msg)) return 'content_type'
  if (/No direct content|No page/i.test(msg)) return 'empty'
  return 'fetch_error'
}

export async function retry(
  item: Item,
  read: (u: URL) => Promise<Page>,
  feed: (u: URL) => Promise<string>,
  search: (i: Item) => Promise<string[]>,
) {
  let reason = ''
  const seen = new Set<string>()
  const primary = await check(item, async (u) => {
    seen.add(u.href)
    try {
      return await read(u)
    } catch (e) {
      reason ||= failureCode(e)
      throw e
    }
  }, async (u) => {
    try {
      return await feed(u)
    } catch (e) {
      reason ||= failureCode(e)
      throw e
    }
  }, search)
  if (primary.verdict !== 'unavailable' && primary.verdict !== 'missing') {
    return { ...primary, reason: primary.verdict === 'unsafe' ? 'unsafe' : 'read' }
  }
  reason ||= item.feed && !seen.size ? 'episode_not_found' : seen.size ? 'unreadable' : 'lookup_failed'
  const candidates = new Set<string>()
  const add = (s: string) => {
    const url = pageUrl(s)
    if (url && !seen.has(url) && !url.includes('.gaycities.com/events/')) candidates.add(url)
  }
  if (!item.noSearch) {
    item.alternatives?.forEach(add)
    if (seen.size && candidates.size < 2) {
      try {
        for (const url of await search(item)) add(url)
      } catch { /* keep primary failure */ }
    }
  }
  if (!candidates.size) return { ...primary, reason, alternative_count: 0 }
  const other = await check(
    { ...item, discover: true, strictDate: true, feed: undefined, links: [...candidates].slice(0, 3) },
    read,
    feed,
    () => Promise.resolve([]),
  )
  if (other.verdict === 'confirmed' || other.verdict === 'unclear') {
    return {
      ...other,
      reason,
      alternative: 'url' in other ? other.url : undefined,
      alternative_count: Math.min(3, candidates.size),
    }
  }
  return { ...primary, reason, alternative_count: Math.min(3, candidates.size) }
}
