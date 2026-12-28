// PinkUK's global event listing publishes a 160-character teaser as JSON-LD.
// Capture it as evidence, never present a clipped sentence as event copy.
import { parse, type DefaultTreeAdapterTypes } from 'npm:parse5@8.0.1'
import { extractJsonLdEvents } from './jsonld-event.ts'
import { assertPublicHttpUrl } from './ssrf-guard.ts'

export const PINKUK_SOURCE = 'agenda-pinkuk-future-prides'

const flat = (s: string) => s.replace(/\s+/g, ' ').trim()
export function isPinkukPreview(value: unknown): boolean {
  if (typeof value !== 'string') return false
  const s = flat(value)
  return /(?:\[\.\.\.\]|…|\.\.\.)$/.test(s) ||
    (s.length >= 155 && s.length <= 160 && !/[.!?]$/.test(s))
}

/** Exact source event path (the listing emits /events//events/). */
export function pinkukEventUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  try {
    const u = new URL(value.replace(/\/events\/\/events\//, '/events/'))
    if (u.origin !== 'https://pinkuk.com' || u.username || u.password || u.search || u.hash ||
      !/^\/events\/(?:[^/]+\/){3,}[^/]+\/?$/.test(u.pathname)) return null
    return u.href
  } catch { return null }
}

type Node = DefaultTreeAdapterTypes.Node
type Element = DefaultTreeAdapterTypes.Element
const attr = (n: Element, name: string) => n.attrs.find(a => a.name === name)?.value
const excluded = new Set(['script','style','template','noscript','iframe','svg','math','nav','form','aside','button'])
const isHidden = (n: Element) => attr(n, 'hidden') !== undefined ||
  attr(n, 'aria-hidden')?.toLowerCase() === 'true' ||
  /display\s*:\s*none|visibility\s*:\s*hidden/i.test(attr(n, 'style') ?? '')

function readable(node: Node, depth = 0): string {
  if (depth > 100) return ''
  if ('tagName' in node && (excluded.has(node.tagName) || isHidden(node))) return ''
  if (node.nodeName === '#text' && 'value' in node) return node.value
  if ('tagName' in node && node.tagName === 'br') return '\n'
  if ('tagName' in node && /^h[1-6]$/.test(node.tagName)) return ''
  const text = 'childNodes' in node ? node.childNodes.map(child => readable(child, depth + 1)).join('') : ''
  return 'tagName' in node && ['p','div','li'].includes(node.tagName) ? '\n\n' + text + '\n\n' : text
}

function officialLink(value: unknown): string | null {
  if (typeof value !== 'string') return null
  try {
    const url = assertPublicHttpUrl(value)
    if (url.username || url.password || url.hostname === 'pinkuk.com' || !url.hostname.includes('.')) return null
    if (url.searchParams.get('utm_source')?.toLowerCase() === 'pinkuk') url.searchParams.delete('utm_source')
    return url.href
  } catch { return null }
}

/** Only fill missing content from this exact detail, not clock times, offers,
 * inferred price, or the generic page. An explicit website link is information,
 * never a ticket. Retain the original PinkUK URL as the source receipt. */
export function pinkukDetailEvidence(
  html: string, pageUrl: string,
  event: { title: string; start_date?: unknown; external_id?: unknown; data_source?: unknown },
  sources: { source_slug?: string; source_url?: string }[],
): { sourceUrl: string; description?: string; website?: string } | null {
  const page = pinkukEventUrl(pageUrl)
  if (!page || html.length > 500_000 || event.data_source !== PINKUK_SOURCE ||
    event.external_id !== 'url-' + page ||
    !sources.some(s => s.source_slug === PINKUK_SOURCE && pinkukEventUrl(s.source_url) === page)) return null
  const day = typeof event.start_date === 'string' ? event.start_date.slice(0, 10) : ''
  const candidates = extractJsonLdEvents(html, page)
  if (candidates.length !== 1) return null
  const candidate = candidates[0]
  if (flat(candidate.title) !== flat(event.title) || !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    candidate.start.slice(0, 10) !== day || pinkukEventUrl(candidate.url) !== page) return null
  const canonicals: string[] = []
  const info: Element[] = []
  const links: string[] = []
  let tooDeep = false
  function walk(node: Node, depth = 0) {
    if (depth > 100) { tooDeep = true; return }
    if ('tagName' in node) {
      if (excluded.has(node.tagName) || isHidden(node)) return
      if (node.tagName === 'link' && attr(node, 'rel') === 'canonical') {
        const u = pinkukEventUrl(attr(node, 'href')); if (u) canonicals.push(u)
      }
      if (node.tagName === 'div' && attr(node, 'id') === 'nav-info') info.push(node)
      if (node.tagName === 'a' && (attr(node, 'class') ?? '').split(/\s+/).includes('weblinkclick') &&
        attr(node, 'title') === 'go to their website' &&
        flat(readable(node)).replace(/’/g, "'") === flat(candidate.title) + "'s website") {
        const u = officialLink(attr(node, 'href')); if (u) links.push(u)
      }
    }
    if ('childNodes' in node) node.childNodes.forEach(child => walk(child, depth + 1))
  }
  walk(parse(html))
  if (tooDeep || canonicals.length !== 1 || canonicals[0] !== page || info.length !== 1) return null
  let description: string | undefined
  const preview = flat(candidate.description ?? '')
  const prefix = preview.startsWith(flat(candidate.title) + ' ') ? preview.slice(flat(candidate.title).length + 1) : preview
  if (isPinkukPreview(preview) && prefix.length >= 60) {
    const paragraphs = readable(info[0]).split(/\n\s*\n/).map(flat).filter(Boolean)
    let accum = ''
    for (const paragraph of paragraphs) {
      accum = flat(accum + ' ' + paragraph)
      if (accum.length > 4000 || !(prefix.startsWith(accum) || accum.startsWith(prefix))) break
      // Stop at the first complete source paragraph covering the preview.
      if (accum.startsWith(prefix) && accum.length > prefix.length &&
        /[.!?]$/.test(accum) && !/[<>]/.test(accum) &&
        !/accept cookies|cookie policy|privacy policy|sign in to read|all rights reserved/i.test(accum)) {
        description = accum; break
      }
    }
  }
  return { sourceUrl: page, ...(description ? { description } : {}),
    ...([...new Set(links)].length === 1 ? { website: links[0] } : {}) }
}
