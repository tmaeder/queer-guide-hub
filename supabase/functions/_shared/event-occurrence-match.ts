/** Does this page speak about THIS event? A reachable venue homepage, or another event's JSON-LD, does not. */
type Node = Record<string, unknown>
export interface Occurrence { confirmed: boolean; eventStatus: string | null; availability: string | null }
export interface OccurrenceTarget { title: string | null; start_date: string | null; timezone?: string | null }

const fold = (v: string) => v.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/&(?:amp|#0?38);/g, '&').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

function localDay(iso: string, timezone?: string | null): string | null {
  const at = new Date(iso)
  if (Number.isNaN(at.valueOf())) return null
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: timezone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)
  } catch { return at.toISOString().slice(0, 10) }
}

function eventNodes(html: string): Node[] {
  const found: Node[] = []
  const visit = (value: unknown, depth = 0): void => {
    if (depth > 6 || found.length > 200) return
    if (Array.isArray(value)) { for (const v of value) visit(v, depth + 1); return }
    if (!value || typeof value !== 'object') return
    const node = value as Node
    const types = Array.isArray(node['@type']) ? node['@type'] : [node['@type']]
    if (types.some(t => typeof t === 'string' && /event$/i.test(t))) found.push(node)
    for (const key of ['@graph', 'subEvent', 'itemListElement', 'item']) if (node[key]) visit(node[key], depth + 1)
  }
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { visit(JSON.parse(m[1].trim())) } catch { /* unreadable markup is not evidence */ }
  }
  return found
}

function sameTitle(a: string, b: string): boolean {
  const x = fold(a), y = fold(b)
  return !!x && !!y && (x === y || (Math.min(x.length, y.length) >= 6 && (` ${x} `.includes(` ${y} `) || ` ${y} `.includes(` ${x} `))))
}

/** The day written out on the page, year included. */
function namesDay(text: string, day: string): boolean {
  const date = new Date(`${day}T00:00:00Z`)
  const [y, m, d] = day.split('-')
  const numeric = [`${y} ${m} ${d}`, `${d} ${m} ${y}`, `${Number(d)} ${Number(m)} ${y}`, `${m} ${d} ${y}`]
  const written = ['en-GB', 'en-US', 'de-DE', 'fr-FR', 'es-ES', 'it-IT', 'nl-NL', 'pt-PT'].flatMap(locale =>
    (['long', 'short'] as const).map(month => fold(new Intl.DateTimeFormat(locale, { timeZone: 'UTC', year: 'numeric', month, day: 'numeric' }).format(date))))
  return [...numeric, ...written].some(form => text.includes(` ${form} `))
}

export function readOccurrence(html: string, event: OccurrenceTarget): Occurrence {
  const none: Occurrence = { confirmed: false, eventStatus: null, availability: null }
  const title = event.title ?? ''
  const day = event.start_date ? localDay(event.start_date, event.timezone) : null
  if (!html || !title || !day) return none
  const match = eventNodes(html).find(node => {
    if (typeof node.name !== 'string' || typeof node.startDate !== 'string' || !sameTitle(node.name, title)) return false
    // As published (the venue's own calendar day), or the same instant.
    return node.startDate.slice(0, 10) === day || localDay(node.startDate, event.timezone) === day
  })
  if (match) {
    const offers = Array.isArray(match.offers) ? match.offers : [match.offers]
    // Sold out only if no offer is left.
    const open = offers.map(o => (o as Node | undefined)?.availability).filter((a): a is string => typeof a === 'string')
    return { confirmed: true, eventStatus: typeof match.eventStatus === 'string' ? match.eventStatus : null,
      availability: open.find(a => !/sold_?out/i.test(a)) ?? open[0] ?? null }
  }
  const text = ` ${fold(html.replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' '))} `
  return { ...none, confirmed: fold(title).length >= 6 && text.includes(` ${fold(title)} `) && namesDay(text, day) }
}
