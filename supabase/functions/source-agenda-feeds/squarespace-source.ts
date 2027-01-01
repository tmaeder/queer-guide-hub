import { parseSquarespace, type AgendaEvent, type AgendaFeed } from '../_shared/agenda-feeds.ts'

const QSC_FEEDS = new Set(['queer-social-club-portland', 'queer-social-club-seattle'])

/** The source embeds non-visible per-block styles inside its event HTML. Remove
 * the style element before htmlToText strips only the tags; do not remove
 * escaped markup, CSS-like prose, dates, links, or any other source field.
 */
function withoutStyleMarkup(value: unknown): unknown {
  if (typeof value !== 'string') return value
  return value.replace(/<style(?=[\s>])(?:[^>"']|"[^"]*"|'[^']*')*>[\s\S]*?(?:<\/style\s*>|$)/gi, '')
}

function cleanItem(item: unknown): unknown {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return item
  const row = item as Record<string, unknown>
  const excerpt = withoutStyleMarkup(row.excerpt)
  const body = withoutStyleMarkup(row.body)
  if (excerpt === row.excerpt && body === row.body) return item
  return { ...row, ...(excerpt === row.excerpt ? {} : { excerpt }), ...(body === row.body ? {} : { body }) }
}

export function parseSquarespaceSource(json: unknown, feed: AgendaFeed, nowMs = Date.now()): AgendaEvent[] {
  if (!QSC_FEEDS.has(feed.slug) || !json || typeof json !== 'object' || Array.isArray(json)) {
    return parseSquarespace(json, feed, nowMs)
  }
  const original = json as Record<string, unknown>
  const clean = { ...original }
  for (const key of ['upcoming', 'items', 'past']) {
    const items = original[key]
    if (Array.isArray(items)) clean[key] = items.map(cleanItem)
  }
  return parseSquarespace(clean, feed, nowMs)
}
