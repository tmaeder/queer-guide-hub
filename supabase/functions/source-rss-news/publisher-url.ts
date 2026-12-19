// A news article must link to the publisher's page, never to the aggregator
// it reached us through. Bing News wraps the publisher URL in an apiclick
// redirect, so it is unwrapped. A Google News redirect (opaque encoded id since
// 2024), a headtopics re-host and an MSN syndicated copy carry no recoverable
// publisher URL, so such items are dropped rather than stored with the
// aggregator as their link.

const UNRESOLVABLE = /(^|\.)(news\.google\.com|headtopics\.com|msn\.com)$/i

export function publisherArticleUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null
  try {
    let url = new URL(raw.trim())
    if (/(^|\.)bing\.com$/i.test(url.hostname) && url.pathname === '/news/apiclick.aspx') {
      url = new URL(url.searchParams.get('url') || '')
    }
    if (!['http:', 'https:'].includes(url.protocol) || UNRESOLVABLE.test(url.hostname)) return null
    return url.href
  } catch {
    return null
  }
}

/** Rewrites each item's url to the publisher article; drops items that have none. */
export function withPublisherUrls(items: Record<string, unknown>[]): { items: Record<string, unknown>[]; dropped: number } {
  const out: Record<string, unknown>[] = []
  for (const item of items) {
    if (item.url == null) { out.push(item); continue }
    const url = publisherArticleUrl(item.url)
    if (url) out.push({ ...item, url })
  }
  return { items: out, dropped: items.length - out.length }
}
