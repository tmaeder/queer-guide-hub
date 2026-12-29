// Canonical, bounded public source discovery for a personality with a stored QID.
// No arbitrary URL input, no HTTP redirects, no MediaWiki page redirects.
// This only returns source text; the existing verifier still requires verbatim
// quotes and writes pending claims. Human editorial approval remains mandatory.
import { hasLgbtqTerm } from './personality-grounding.ts'

const UA = 'QueerGuideBot/1.0 (https://queer.guide; personality-source-verify)'
const MAX_JSON_BYTES = 1_000_000
const MAX_TEXT = 14_000
const MAX_LATE_TEXT = 4_000
const MAX_LATE_PARAGRAPHS = 2
const OMITTED = '\n\n[Article text omitted; do not quote across excerpts.]\n\n'
const TIMEOUT_MS = 10_000
const QID = /^Q[1-9][0-9]{0,15}$/

type JsonObject = Record<string, unknown>
const obj = (value: unknown): JsonObject =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : {}

interface SourceDecision {
  slug: string
  decision: string | null
  identity_match: string | null
}

interface WikiCandidate {
  wikidata_qid: string | null
  name: string
  birth_date: string | null
  sources: SourceDecision[]
}

export interface CanonicalWikipediaSource {
  url: string
  title: string
  text: string
  /** Exact source spans, excluding the synthetic omission marker. */
  evidenceSegments?: string[]
}

export function canonicalWikipediaEligible(c: WikiCandidate): boolean {
  return typeof c.wikidata_qid === 'string' && QID.test(c.wikidata_qid) &&
    !c.sources.some((row) => row.decision === 'hold' ||
      ((row.slug === 'wikidata' || row.slug === 'wikipedia') &&
        row.identity_match != null && row.identity_match !== 'exact'))
}

async function boundedJson(url: URL, fetcher: typeof fetch): Promise<JsonObject> {
  const response = await fetcher(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!response.ok || response.redirected || !response.body ||
      !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) {
    throw new Error('invalid canonical API response')
  }
  const contentLength = response.headers.get('content-length')
  if (contentLength != null && (!/^\d+$/.test(contentLength) || Number(contentLength) > MAX_JSON_BYTES)) {
    await response.body.cancel()
    throw new Error('canonical API response too large')
  }
  const reader = response.body.getReader()
  let size = 0
  const chunks: Uint8Array[] = []
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > MAX_JSON_BYTES) {
        await reader.cancel()
        throw new Error('canonical API response too large')
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return obj(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)))
}

const WORD_CHARS = '\\p{L}\\p{M}\\p{N}'
const normalName = (value: string): string =>
  value.normalize('NFKC')
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‐-―−]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function wholeName(text: string, name: string): boolean {
  const normalized = normalName(name)
  if (!normalized) return false
  return new RegExp(`(^|[^${WORD_CHARS}])${escapeRegex(normalized)}(?=$|[^${WORD_CHARS}])`, 'u')
    .test(normalName(text))
}

const DISAMBIGUATOR = /\b(musician|singer|rapper|composer|producer|actor|actress|artist|performer|dj|band|group|duo|writer|songwriter|pianist|guitarist|dancer|conductor|entertainer|politician|director|disambiguation)\b/i
const nontrivialName = (value: string): boolean =>
  (value.match(/\p{L}/gu) ?? []).length >= 3 && !DISAMBIGUATOR.test(value)

/** For manually entered stage/legal aliases, require both exact name parts in
 * the lead and a known birth year. Never interpret an occupational parenthesis
 * as an alias. A literal full name still follows the ordinary identity path. */
export function canonicalArticleNamesPerson(text: string, name: string, birthDate: string | null): boolean {
  const year = birthDate?.match(/^(\d{4})-\d{2}-\d{2}$/)?.[1]
  if (birthDate && (!year || !wholeName(text, year))) return false
  if (wholeName(text, name)) return true
  if (!year) return false
  const alias = name.trim().match(/^([^()]+) \(([^()]+)\)$/u)
  if (!alias) return false
  const [, outer, inner] = alias
  if (!nontrivialName(outer) || !nontrivialName(inner) ||
      normalName(outer) === normalName(inner) ||
      ![outer, inner].some((part) => part.trim().split(/\s+/u).length >= 2)) return false
  // Wiki article leads normally establish names and dates. Do not satisfy
  // an alias match from incidental name mentions deeper in the article.
  const lead = text.slice(0, 1000)
  return wholeName(lead, outer) && wholeName(lead, inner) && wholeName(lead, year)
}

/** Only inspect named biographical sections, not categories, notes, lists,
 * references or incidental mentions in discographies. The shared explicit-term
 * check is a discovery signal, never a claim about the subject or attribution.
 * Require a name (or corroborated stage/legal alias) and term in one sentence;
 * keep the complete paragraph for semantic review, rather than cherry-picking
 * an isolated term or quote. Source/claim/publication gates remain unchanged. */
function boundedArticleText(extract: string, candidate: WikiCandidate): Pick<CanonicalWikipediaSource, 'text' | 'evidenceSegments'> {
  const prefix = extract.slice(0, MAX_TEXT)
  if (extract.length <= MAX_TEXT || hasLgbtqTerm(prefix)) return { text: prefix }

  const names = [candidate.name]
  const alias = candidate.name.trim().match(/^([^()]+) \(([^()]+)\)$/u)
  const year = candidate.birth_date?.match(/^(\d{4})-\d{2}-\d{2}$/)?.[1]
  const lead = prefix.slice(0, 1000)
  // Same conservative alias corroboration as the identity check above.
  if (alias && year && nontrivialName(alias[1]) && nontrivialName(alias[2]) &&
      normalName(alias[1]) !== normalName(alias[2]) &&
      [alias[1], alias[2]].some((part) => part.trim().split(/\s+/u).length >= 2) &&
      [alias[1], alias[2], year].every((part) => wholeName(lead, part))) {
    names.push(alias[1], alias[2])
  }
  const headings = [...extract.matchAll(/^(={2,6})[ \t]*([^=\n]+?)[ \t]*\1[ \t]*$/gm)]
  const allowedHeading = /^(?:personal life(?: and (?:identity|activism))?|sexual orientation|gender identity|(?:lgbtq?\+?|lgbti\+?) (?:activism|advocacy))$/i
  const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' })
  const later: string[] = []
  let used = 0
  for (let i = 0; i < headings.length && later.length < MAX_LATE_PARAGRAPHS; i++) {
    const heading = headings[i]
    if (heading[1] === '==' && /^(?:notes|references|external links|see also|bibliography)$/i.test(heading[2].trim())) break
    if (heading[1] !== '==' || (heading.index ?? 0) < MAX_TEXT || !allowedHeading.test(heading[2].trim())) continue
    const start = (heading.index ?? 0) + heading[0].length
    const end = headings[i + 1]?.index ?? extract.length
    // MediaWiki plaintext emits each paragraph on its own line. Never splice
    // a complete paragraph into snippets or generate a cross-gap quotation.
    for (const line of extract.slice(start, end).split('\n')) {
      const paragraph = line.trim()
      if (!paragraph || used + OMITTED.length + paragraph.length > MAX_LATE_TEXT ||
          !hasLgbtqTerm(paragraph)) continue
      if (![...segmenter.segment(paragraph)].some(({ segment }) =>
        hasLgbtqTerm(segment) && names.some((name) => wholeName(segment, name)))) continue
      later.push(paragraph)
      used += OMITTED.length + paragraph.length
      if (later.length >= MAX_LATE_PARAGRAPHS) break
    }
  }
  if (!later.length) return { text: prefix }
  const evidenceSegments = [prefix.slice(0, MAX_TEXT - used), ...later]
  return { text: evidenceSegments.join(OMITTED), evidenceSegments }
}

// ASCII C0 and DEL are invalid in canonical sitelink titles. Keep all
// other Unicode code points unchanged.
function hasAsciiControl(value: string): boolean {
  for (const char of value) {
    const code = char.charCodeAt(0)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

function isHuman(entity: JsonObject): boolean {
  const p31 = obj(entity.claims).P31
  return Array.isArray(p31) && p31.some((entry) => {
    const claim = obj(entry)
    const snak = obj(claim.mainsnak)
    const data = obj(snak.datavalue)
    return claim.rank !== 'deprecated' && snak.snaktype === 'value' &&
      data.type === 'wikibase-entityid' && obj(data.value).id === 'Q5'
  })
}

/** Only exact human QID + canonical enwiki sitelink + matching pageprops QID. */
export async function discoverCanonicalWikipedia(
  candidate: WikiCandidate,
  fetcher: typeof fetch = fetch,
): Promise<CanonicalWikipediaSource | null> {
  if (!canonicalWikipediaEligible(candidate)) return null
  const qid = candidate.wikidata_qid!
  try {
    const entityUrl = new URL('https://www.wikidata.org/w/api.php')
    entityUrl.search = new URLSearchParams({
      action: 'wbgetentities', format: 'json', props: 'sitelinks|claims',
      sitefilter: 'enwiki', ids: qid,
    }).toString()
    const entityResult = await boundedJson(entityUrl, fetcher)
    if (entityResult.redirects || entityResult.error) return null
    const entity = obj(obj(entityResult.entities)[qid])
    if (entity.id !== qid || entity.type !== 'item' || entity.missing !== undefined || !isHuman(entity)) return null
    const sitelink = obj(obj(entity.sitelinks).enwiki)
    const title = sitelink.title
    if (sitelink.site !== 'enwiki' || typeof title !== 'string' ||
        !title.trim() || title.length > 512 || hasAsciiControl(title)) return null

    const pageUrl = new URL('https://en.wikipedia.org/w/api.php')
    pageUrl.search = new URLSearchParams({
      action: 'query', format: 'json', formatversion: '2',
      prop: 'extracts|pageprops', explaintext: '1', ppprop: 'wikibase_item', titles: title,
    }).toString()
    const pageResult = await boundedJson(pageUrl, fetcher)
    const query = obj(pageResult.query)
    if (pageResult.error || query.redirects || query.interwiki || !Array.isArray(query.pages) || query.pages.length !== 1) return null
    const page = obj(query.pages[0])
    if (page.ns !== 0 || page.missing !== undefined || page.invalid !== undefined ||
        page.title !== title || obj(page.pageprops).wikibase_item !== qid ||
        typeof page.extract !== 'string' || !page.extract.trim()) return null
    const prefix = page.extract.slice(0, MAX_TEXT)
    // Exact whole-token names and known dates corroborate the stored QID;
    // the only alias exception requires both lead names and a known birth year.
    if (!canonicalArticleNamesPerson(prefix, candidate.name, candidate.birth_date)) return null
    return {
      title,
      url: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(title.replace(/ /g, '_')),
      ...boundedArticleText(page.extract, candidate),
    }
  } catch {
    return null
  }
}
