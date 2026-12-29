// Canonical, bounded public source discovery for a personality with a stored QID.
// No arbitrary URL input, no HTTP redirects, no MediaWiki page redirects.
// This only returns source text; the existing verifier still requires verbatim
// quotes and writes pending claims. Human editorial approval remains mandatory.
import { pageNamesPerson } from './personality-grounding.ts'

const UA = 'QueerGuideBot/1.0 (https://queer.guide; personality-source-verify)'
const MAX_JSON_BYTES = 1_000_000
const MAX_TEXT = 14_000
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
        !title.trim() || title.length > 512 || /[\u0000-\u001f\u007f]/.test(title)) return null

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
    const text = page.extract.slice(0, MAX_TEXT)
    // No namesake/alias guessing; exact name and known birth year are additional
    // checks to a manually entered QID. Unsupported aliases stay pending.
    if (!pageNamesPerson(text, candidate.name, candidate.birth_date)) return null
    return {
      title,
      url: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(title.replace(/ /g, '_')),
      text,
    }
  } catch {
    return null
  }
}
