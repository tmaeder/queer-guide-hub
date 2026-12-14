import { fetchEvidence, sourceUrl } from './evidence.ts'
import { isDescriptionTranslation, type Context, type Evidence } from './policy.ts'

const MAX_ATTEMPTS = 4
const MAX_EVIDENCE = 2
/** Discover only explicit URLs from the public context; never guess a domain or trust a search snippet. */
export function sourceCandidates(context: Context): string[] {
  const urls = new Set<string>()
  const add = (value: unknown) => {
    if (typeof value !== 'string' || value.length > 2048) return
    try {
      const candidate = new URL(value)
      // Legacy public records often store HTTP. Attempt the same destination
      // over TLS; never send an HTTP request or follow a downgrade redirect.
      if (candidate.protocol === 'http:' && !candidate.port) candidate.protocol = 'https:'
      const url = sourceUrl(candidate.href)
      url.hash = ''
      urls.add(url.href)
    } catch { /* Invalid/private/HTTP URLs are not destinations. */ }
  }
  // The ingested article/event URL is more specific than detector metadata or
  // a generic operator homepage. Do not let four stale alternatives hide it.
  const sourceContent = context.proposal?.source_content as { normalized?: unknown } | null | undefined
  const normalized = sourceContent?.normalized
  if (normalized && typeof normalized === 'object' && !Array.isArray(normalized)) {
    const source = normalized as Record<string, unknown>
    if (Array.isArray(source.urls)) for (const url of source.urls.slice(0, 4)) add(url)
    add(source.source_url); add(source.url)
  }
  for (const url of context.urls) add(url)
  let visited = 0
  const walk = (value: unknown, depth = 0) => {
    if (++visited > 2000 || depth > 6 || !value || typeof value !== 'object') return
    if (Array.isArray(value)) { for (const entry of value) walk(entry, depth + 1); return }
    for (const [key, entry] of Object.entries(value)) {
      if (['url', 'source_url', 'website', 'official_website', 'ticket_url'].includes(key)) add(entry)
      else if (key === 'urls' && Array.isArray(entry)) { for (const url of entry.slice(0, 4)) add(url) }
      else if (entry && typeof entry === 'object') walk(entry, depth + 1)
    }
  }
  // These are service-projected public fields. Do not crawl item metadata, raw payloads or free text.
  for (const value of [context.record, context.proposal, context.related, context.research]) walk(value)
  return [...urls].slice(0, MAX_ATTEMPTS)
}

/** Native SQL qualifies the immutable capture and binds it into the apply-time context hash. */
function capturedCategoryEvidence(context: Context): Evidence | null {
  if (context.blocker || context.item.queue_type !== 'event-quality' ||
      context.item.meta?.issue_code !== 'CATEGORY_UNRESOLVED' || context.record?.event_type !== 'other' ||
      !context.candidates.length || context.candidates.some(c => c.action !== 'approve' ||
        c.id !== 'category_' + c.payload.event_type)) return null
  const value = context.related.category_source
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const source = value as Record<string, unknown>
  if (source.version !== 1 || source.event_id !== context.record.id || source.title !== context.record.title ||
      typeof source.payload_hash !== 'string' || !/^[a-f0-9]{64}$/.test(source.payload_hash) ||
      typeof source.description !== 'string' || source.description.trim().length < 40 || source.description.length > 18000 ||
      typeof source.retrieved_at !== 'string' || !Number.isFinite(Date.parse(source.retrieved_at)) ||
      typeof source.source_url !== 'string' || typeof source.start_date !== 'string' ||
      typeof context.record.start_date !== 'string' || !Number.isFinite(Date.parse(source.start_date)) ||
      Date.parse(source.start_date) !== Date.parse(context.record.start_date)) return null
  if (typeof source.country !== 'string' || !/^[A-Z]{2}$/.test(source.country) ||
      (source.end_date === null ? context.record.end_date !== null :
        typeof source.end_date !== 'string' || typeof context.record.end_date !== 'string' ||
        !Number.isFinite(Date.parse(source.end_date)) || Date.parse(source.end_date) !== Date.parse(context.record.end_date))) return null
  let url: URL
  try { url = sourceUrl(source.source_url) } catch { return null }
  if (url.hostname !== 'outxout.com' || url.search || url.hash ||
      !/^\/event\/[a-z0-9][a-z0-9-]+$/.test(url.pathname) ||
      'event/' + url.pathname.slice('/event/'.length) !== context.record.external_id ||
      context.record.data_source !== 'outxout') return null
  return { url: url.href, retrieved_at: source.retrieved_at, kind: 'captured_publisher',
    text: JSON.stringify({ scope: 'Archived publisher occurrence. Evidence only for the activity category explicitly described here. Does not verify current operation, publication, consent, dates, ownership, safety or accessibility.',
      capture_sha256: source.payload_hash, title: source.title, start_date: source.start_date, end_date: source.end_date, country: source.country,
      description: source.description }) }
}

/** Native SQL proves public membership, empty locale and absence of human holds. */
export function descriptionTranslationEvidence(context: Context): Evidence | null {
  if (context.blocker || context.item.queue_type !== 'ai-suggestions' || !isDescriptionTranslation(context.candidates)) return null
  const value = context.related.translation_source
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const source = value as Record<string, unknown>
  const proposal = context.proposal
  const current = proposal?.current_value as { value?: unknown } | undefined
  const proposed = proposal?.proposed_value as { field?: unknown; value?: unknown } | undefined
  const approve = context.candidates.find(c => c.id === 'approve_translation')
  if (source.version !== 1 || source.policy !== 'description_fidelity:v1' ||
      !['cities', 'countries'].includes(String(source.entity_type)) || source.entity_type !== proposal?.entity_type ||
      source.suggestion_id !== proposal?.id || source.entity_id !== proposal?.entity_id || source.entity_id !== context.record?.id ||
      proposal?.status !== 'pending' || proposal.suggestion_type !== 'translation' || proposed?.field !== 'description' ||
      context.record?.seo_indexable !== true || (context.record.shell_status != null && context.record.shell_status !== 'real') ||
      context.record.duplicate_of_id != null || source.field !== 'description' || source.locale !== proposal.locale ||
      typeof source.locale !== 'string' || !/^[a-z]{2}(-[A-Za-z]{2,4})?$/.test(source.locale) || source.locale === 'en' ||
      typeof source.original !== 'string' || source.original.trim().length < 40 || source.original.length > 18000 ||
      typeof source.translation !== 'string' || source.translation.trim().length < 10 || source.translation.length > 18000 ||
      source.original !== context.record.description || source.original !== current?.value || source.translation !== proposed.value ||
      typeof source.source_hash !== 'string' || !/^[a-f0-9]{32}$/.test(source.source_hash) ||
      approve?.payload.source_hash !== source.source_hash || approve.payload.locale !== source.locale ||
      context.candidates.some(c => c.action === 'approve' && c.id !== 'approve_translation')) return null
  return { url: 'https://queer.guide/admin', retrieved_at: new Date().toISOString(), kind: 'translation_source',
    text: JSON.stringify({ scope: 'Translation fidelity only against the current public English description. No underlying facts are independently verified.',
      suggestion_id: source.suggestion_id, entity_type: source.entity_type, entity_id: source.entity_id,
      locale: source.locale, original: source.original, translation: source.translation, source_hash: source.source_hash }) }
}

/** Direct bounded retrieval; internal evidence supports only its qualified narrow decision. */
export async function recoverSources(context: Context, fetcher: typeof fetch = fetch): Promise<{ evidence: Evidence[]; errors: string[]; attempted: number }> {
  const translation = descriptionTranslationEvidence(context)
  if (translation) return { evidence: [translation], errors: [], attempted: 0 }
  const captured = capturedCategoryEvidence(context)
  if (captured) return { evidence: [captured], errors: [], attempted: 0 }
  const evidence: Evidence[] = [], errors: string[] = []
  const urls = sourceCandidates(context)
  let attempted = 0
  for (const url of urls) {
    attempted++
    try { evidence.push(await fetchEvidence(url, fetcher)) }
    catch (error) { errors.push(error instanceof Error ? error.message : 'Source fetch failed') }
    if (evidence.length === MAX_EVIDENCE) break
  }
  return { evidence, errors, attempted }
}
