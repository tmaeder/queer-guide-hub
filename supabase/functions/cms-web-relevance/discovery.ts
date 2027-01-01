import { firecrawlCreditUsage } from '../_shared/firecrawl.ts'
import { external, type Item, type Page, verify } from './evidence.ts'

const agent = 'QueerGuide-CMS/1.0 (https://queer.guide)'
const userAgent = { 'User-Agent': agent }
export const pageUrl = (url: string) => {
  const u = external(url)
  if (
    !u ||
    /(^|\.)(google\.[a-z.]+|bing\.com|duckduckgo\.com|web\.archive\.org|archive\.org|r\.jina\.ai|translate\.goog|xhamster\.com|pornhub\.com)$/i
      .test(u.hostname) ||
    /\/(search|login|signup|register|results)(\/|$)|\.(mp3|m4a|mp4|xml|rss|pdf)$/i.test(u.pathname)
  ) return null
  return u.href
}
function field(block: string, key: 'guid' | 'link' | 'title') {
  const start = block.match(new RegExp('<' + key + '(?:\\s[^>]*)?>', 'i'))
  if (!start || start.index === undefined) return ''
  const tail = block.slice(start.index + start[0].length)
  const end = tail.toLowerCase().indexOf('</' + key + '>')
  if (end < 0 || end > 1900) return ''
  return tail.slice(0, end).trim().replace(/^<!\[CDATA\[|\]\]>$/g, '').replaceAll('&amp;', '&').trim()
}
// GUID is an identifier, not a URL. Never use enclosure/audio or channel links.
export function episodePage(xml: string, guid: string, name = '') {
  if (!guid || !xml || xml.length > 6_000_000) return null
  const normalize = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()
  const title = normalize(name)
  const matches: string[] = []
  for (const part of xml.split(/<item(?:\s[^>]*)?>/i).slice(1)) {
    const end = part.search(/<\/item>/i)
    if (end < 0) continue
    const item = part.slice(0, end)
    if (field(item, 'guid') === guid) return pageUrl(field(item, 'link'))
    if (title.length >= 16 && normalize(field(item, 'title')) === title) matches.push(field(item, 'link'))
  }
  return matches.length === 1 ? pageUrl(matches[0]) : null
}
// Buzzsprout omits <link> on some episodes. Resolve numeric identifiers only.
export function buzzsproutPage(feed: URL, guid: string) {
  const show = feed.hostname === 'rss.buzzsprout.com' && feed.pathname.match(/^\/(\d{1,12})\.rss$/)
  const episode = guid.match(/^Buzzsprout-(\d{1,12})$/)
  return show && episode ? 'https://www.buzzsprout.com/' + show[1] + '/episodes/' + episode[1] : null
}
async function encyclopedia(item: Item) {
  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    prop: 'info',
    inprop: 'url',
    redirects: '1',
    titles: item.name,
  })
  if (item.qid && /^Q[1-9]\d+$/.test(item.qid)) {
    const res = await fetch('https://www.wikidata.org/wiki/Special:EntityData/' + item.qid + '.json', {
      headers: userAgent,
      redirect: 'error',
      signal: AbortSignal.timeout(5500),
    })
    if (res.ok) {
      const sites = (await res.json()).entities?.[item.qid]?.sitelinks
      const url = sites?.enwiki?.url ?? sites?.dewiki?.url
      if (typeof url === 'string' && /^https:\/\/(en|de)\.wikipedia\.org\/wiki\//.test(url)) return [url]
    } else await res.body?.cancel()
  }
  if (/[|#]/.test(item.name)) return []
  const res = await fetch('https://en.wikipedia.org/w/api.php?' + params, {
    headers: userAgent,
    redirect: 'error',
    signal: AbortSignal.timeout(5500),
  })
  if (!res.ok) {
    await res.body?.cancel()
    throw Error('Reference unavailable')
  }
  const result = (await res.json()).query?.pages?.[0]
  return !result?.missing && typeof result?.fullurl === 'string' ? [result.fullurl] : []
}

export function queryFor(item: Item) {
  if (
    !item.discover || item.noSearch || item.kind === 'personalities' || !item.name ||
    item.name.length < 4
  ) return null
  if (/[<>@]|https?:|\d{7}/i.test(item.name)) return null
  const clean = (s: string) => s.replace(/[^\p{L}\p{N} .'-]/gu, ' ').trim().slice(0, 110)
  const subject = clean(item.name)
  if (subject.length < 4) return null
  return [
    '"' + subject + '"',
    clean(item.city ?? ''),
    clean(item.publisher ?? ''),
    item.day?.slice(0, 4),
  ].filter(Boolean).join(' ')
}

// Only use existing plan capacity. Do not buy credits or send private profiles to search.
export function webLookup(key: string | undefined) {
  let used = false
  return async (item: Item): Promise<string[]> => {
    const query = queryFor(item)
    if (!key || used || !query) return []
    used = true
    const credit = await firecrawlCreditUsage(key)
    if (!credit.planCredits || credit.remainingCredits < Math.max(500, credit.planCredits * 0.9) + 10) {
      return []
    }
    const res = await fetch('https://api.firecrawl.dev/v2/search', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(8500),
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, limit: 3, sources: ['web'] }),
    })
    if (!res.ok) {
      await res.body?.cancel()
      throw Error('Lookup unavailable')
    }
    const rows = (await res.json()).data?.web
    if (!Array.isArray(rows)) throw Error('Invalid result')
    return rows.flatMap((row) => typeof row.url === 'string' ? [row.url] : []).slice(0, 3)
  }
}

export async function check(
  item: Item,
  read: (url: URL) => Promise<Page>,
  feed: (url: URL) => Promise<string>,
  search: (item: Item) => Promise<string[]>,
  wiki = encyclopedia,
) {
  if (!item.discover) return verify(item, read)
  let failed = false
  const candidates = new Set<string>()
  function add(raw: string | null) {
    const url = raw && pageUrl(raw)
    if (url) candidates.add(url)
  }
  item.links.forEach(add)
  try {
    if (item.kind === 'news_articles' && item.feed && item.guid) {
      const url = external(item.feed)
      if (url) {
        const episode = buzzsproutPage(url, item.guid)
        add(episode ?? episodePage(await feed(url), item.guid, item.name))
      }
    }
    if ((item.kind === 'unified_tags' || item.kind === 'personalities') && !candidates.size) {
      for (const link of await wiki(item)) add(link)
    }
  } catch {
    failed = true
  }
  if (!candidates.size && queryFor(item)) {
    try {
      for (const link of await search(item)) add(link)
    } catch {
      failed = true
    }
  }
  if (!candidates.size) return { verdict: failed ? 'unavailable' : 'missing' }
  return verify({ ...item, links: [...candidates].slice(0, 3) }, read)
}
