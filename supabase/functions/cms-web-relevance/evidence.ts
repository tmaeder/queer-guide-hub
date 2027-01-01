import { assertPublicHttpUrl } from '../_shared/ssrf-guard.ts'

export type Item = {
  id: string
  lease: string
  table: string
  kind: string
  name: string
  city?: string | null
  links: string[]
  utility: boolean
  discover?: boolean
  alternatives?: string[]
  strictDate?: boolean
  retry?: boolean
  noSearch?: boolean
  feed?: string
  guid?: string
  publisher?: string
  qid?: string
  day?: string
}
export type Page = { finalUrl: string; markdown: string; eventDate?: string; meta?: { title?: string } }
type Result = {
  verdict: 'confirmed' | 'unclear' | 'mismatch' | 'unavailable' | 'unsafe'
  url?: string
  excerpt?: string
}

export function external(value: string): URL | null {
  try {
    const u = assertPublicHttpUrl(value)
    if (
      u.port || u.username || u.password || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname) ||
      /(^|\.)(queer\.guide|localhost|local|internal|test|invalid|example|onion|supabase\.co|gays-cruising\.com)$/i
        .test(u.hostname) ||
      /\/(unsubscribe|logout|reset-password|confirm-email|activate)(\/|$)/i.test(u.pathname)
    ) return null
    u.protocol = 'https:'
    u.hash = ''
    for (const k of [...u.searchParams.keys()]) {
      if (/^(utm_.+|fbclid|gclid|ref|mc_cid|mc_eid)$/i.test(k)) u.searchParams.delete(k)
      else if (
        !/^(id|p|page|lang|article|event|product|v|title|item|story|post|event_id)$/i.test(k) ||
        !/^[\p{L}\p{N}_ .-]{1,100}$/u.test(u.searchParams.get(k) ?? '')
      ) return null
    }
    return u.href.length <= 1800 ? u : null
  } catch {
    return null
  }
}
const normalize = (s: string) =>
  s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const matches = (body: string, term: string) => Boolean(term) && (' ' + body + ' ').includes(' ' + term + ' ')
const community =
  /\b(?:queer\w*|lgbt[a-z]*|lsbti[a-z]*|lesbi[a-z]+|schwul[a-z]*|gay[s]?|asexual\w*|aromantic\w*|transgender|nonbinary|non binary|bisex[a-z]+|intersex[a-z]*|same sex|homophob[a-z]*|transphob[a-z]*|homosex[a-z]+|regenbogenfamilien)\b|同性恋|同性戀|동성애|クィア|酷儿|酷兒|лгбт|квир|مجتمع الميم/u
const role =
  /\b(activis\w*|advoca\w*|campaign\w*|founded|founder|cofounder|rights activist|organises|organizes|organised|organized|aktivis\w*|grund\w*|engagier\w*|militant\w*|derechos|droits)\b/
const conflict =
  /\b(not (a |an )?(gay|queer|lgbt\w*)|no longer|permanently closed|dauerhaft geschlossen|nicht queer|kein queer\w*|cancelled|canceled|abgesagt)\b/
export function assess(item: Item, page: Page, requested: URL): Result {
  const target = external(page.finalUrl)
  if (
    !target || target.hostname.replace(/^www\./, '') !== requested.hostname.replace(/^www\./, '') ||
    (requested.pathname !== '/' && target.pathname === '/')
  ) return { verdict: 'mismatch', url: requested.href }
  const url = target.href
  const text = page.markdown.slice(0, 60000).replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(
    /\[([^\]]+)\]\([^)]*\)/g,
    '$1',
  )
    .replace(/https?:\/\/\S+/g, ' ').replace(/[*_#]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (
    text.length < 60 ||
    /captcha|access denied|verify you are human|just a moment|checking your browser|page not found/i
      .test(text.slice(0, 500))
  ) return { verdict: 'unavailable', url }
  const title = normalize(page.meta?.title ?? '')
  const name = normalize(item.name ?? '')
  const body = normalize(text)
  if (name.length < 4 || (!matches(title, name) && !matches(body, name))) {
    return { verdict: 'mismatch', url }
  }
  const place = [
    'events',
    'tour',
    'retreat',
    'cruise',
    'festivals',
    'organizations',
    'cms_landmarks',
    'guides',
  ].includes(item.kind)
  if (place && item.city && !matches(title + ' ' + body, normalize(item.city))) {
    return { verdict: 'mismatch', url }
  }
  const heading = matches(title, name)
  if (item.discover) {
    if (!heading || (place && !item.city)) return { verdict: 'mismatch', url }
    if (item.day && page.eventDate && page.eventDate !== item.day) return { verdict: 'mismatch', url }
    if (item.day && !page.eventDate) {
      const [year, month, day] = item.day.split('-')
      const dates = text.slice(0, 1200).match(/\b(?:\d{4}-\d{2}-\d{2}|\d{2}[./-]\d{2}[./-]\d{4})\b/g)
      if (item.strictDate && !dates?.length) {
        const monthName =
          'january february march april may june july august september october november december'.split(
            ' ',
          )[Number(month) - 1]
        const header = normalize(text.slice(0, 1200))
        const found = monthName &&
          [monthName, monthName.slice(0, 3)].some((m) =>
            [Number(day), day].some((d) =>
              matches(header, [m, d, year].join(' ')) || matches(header, [d, m, year].join(' '))
            )
          )
        if (!found) return { verdict: 'mismatch', url }
      }
      if (
        dates?.length &&
        !dates.some((d) =>
          [item.day, [day, month, year].join('-'), [month, day, year].join('-')].includes(
            d.replace(/[./]/g, '-'),
          )
        )
      ) {
        return { verdict: 'mismatch', url }
      }
    }
  }
  const lines = text.match(/[^.!?。！？\n]{12,250}[.!?。！？]?/gu) ?? []
  for (const excerpt of lines) {
    const section = normalize(excerpt)
    const named = matches(section, name)
    if (!named) continue
    if (conflict.test(section)) return { verdict: 'unclear', url }
    if (item.utility && item.kind === 'unified_tags') {
      if (named && heading && section.length > 45) return { verdict: 'confirmed', url, excerpt }
      continue
    }
    if (!community.test(section)) continue
    if (item.kind === 'personalities') {
      // A biography can mention other people's activism. Require a subject-led clause.
      if (
        !heading || !section.startsWith(name + ' ') ||
        !role.test(section.slice(name.length, name.length + 90))
      ) continue
    }
    if (
      ['events', 'tour', 'retreat', 'cruise', 'festivals'].includes(item.kind) &&
      !community.test(name) && /\b(gay|queer|lgbt\w*) (bar|venue|club|hotel|pub)\b/.test(section)
    ) continue
    if (item.kind === 'news_articles' && !heading) continue
    if (
      item.kind === 'organizations' &&
      !/\b(community|support\w*|mission|serves?|rights|verein|beratung|angebot\w*|organisation|organization|association|zentrum|for|fur|pour|para)\b/
        .test(section)
    ) continue
    if (item.kind === 'marketplace_listings' && !heading) continue
    return { verdict: 'confirmed', url, excerpt }
  }
  return { verdict: 'unclear', url }
}

export async function verify(item: Item, read: (u: URL) => Promise<Page>): Promise<Result> {
  let best: Result = { verdict: 'unsafe' }
  const rank = { unsafe: 0, unavailable: 1, mismatch: 2, unclear: 3, confirmed: 4 }
  const seen = new Set<string>()
  for (const link of item.links) {
    const url = external(link)
    if (!url || seen.has(url.href)) continue
    seen.add(url.href)
    let result: Result
    try {
      result = assess(item, await read(url), url)
    } catch {
      result = { verdict: 'unavailable', url: url.href }
    }
    if (result.verdict === 'confirmed') return result
    if (rank[result.verdict] > rank[best.verdict]) best = result
  }
  return best
}
