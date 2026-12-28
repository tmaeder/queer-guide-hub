// Exact publisher identity is not a content-quality verdict. RSS uses the
// shared NormalizedItem shape, not the legacy top-level news fields.
type RecordValue = Record<string, unknown>
const record = (v: unknown): RecordValue => v && typeof v === 'object' && !Array.isArray(v) ? v as RecordValue : {}
const text = (v: unknown): string | null => typeof v === 'string' && v.trim() ? v.trim() : null

export interface RssNewsIdentity {
  title: string
  url: string
  sourceId: string
  publishedAt: string | null
}

export function rssNewsIdentity(
  sourceName: string | null | undefined,
  sourceEntityId: string | null | undefined,
  normalized: RecordValue,
): RssNewsIdentity | null {
  if (sourceName !== 'rss-news' || !sourceEntityId) return null
  const meta = record(normalized.metadata)
  const dates = record(normalized.dates)
  const urls = normalized.urls
  if (!Array.isArray(urls) || urls.length !== 1 || typeof urls[0] !== 'string') return null
  const url = urls[0]
  // The exact source receipt must agree; never normalize away an episode ID,
  // query parameter, differing destination or source publisher.
  if (url !== sourceEntityId || url !== normalized.sourceId || url !== meta.url) return null
  try {
    const parsed = new URL(url)
    if (
      !['http:', 'https:'].includes(parsed.protocol) || parsed.username ||
      parsed.password || parsed.pathname === '/' || parsed.hash
    ) return null
  } catch {
    return null
  }
  const sourceId = text(meta.source_id)
  if (!sourceId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sourceId)) return null
  const title = text(normalized.title) ?? text(normalized.name)
  if (!title) return null
  const date = text(meta.published_at) ?? text(dates.start)
  const publishedAt = date && Number.isFinite(Date.parse(date)) ? new Date(date).toISOString() : null
  return { title, url, sourceId, publishedAt }
}

export interface RssCanonicalCandidate {
  id: string
  url: string
  source_id: string | null
  duplicate_of_id: string | null
  archived_at: string | null
}

/** Do not choose an arbitrary record from conflicting candidates. */
export function rssCanonicalMatch(
  identity: RssNewsIdentity,
  candidates: RssCanonicalCandidate[],
): { id: string | null; ambiguous: boolean } {
  const exact = candidates.filter((c) =>
    c.url === identity.url && c.source_id === identity.sourceId &&
    c.duplicate_of_id === null && c.archived_at === null
  )
  return { id: exact.length === 1 ? exact[0].id : null, ambiguous: exact.length > 1 }
}

/** Identity routing cannot dismiss an already held or rejected review. */
export function rssMatchedReviewStatus(previous: string | null | undefined): string {
  return previous === 'approved' || previous === 'pending_review' || previous === 'rejected' ? previous : 'auto'
}

// A matched publisher receipt is not an identical-content verdict. Keep it
// in ordinary quality/enrichment gates while no human decision is recorded.
// This filter is for staged processing only; it never grants commit eligibility.
export const RSS_EXACT_REVIEW_CANDIDATE = [
  'source_name.eq.rss-news', 'source_type.eq.rss-news', 'target_table.eq.news_articles',
  'dedup_status.eq.duplicate', 'dedup_match_table.eq.news_articles', 'ai_validation_status.eq.approved',
  'dedup_match_id.not.is.null', 'dedup_match_score.gte.0.98',
  'dedup_details->>match_type.eq.rss_source_url_exact',
  'reviewed_by.is.null', 'reviewed_at.is.null', 'review_notes.is.null',
  'target_record_id.is.null', 'disposition.eq.pending', 'review_status.in.(auto,pending_review)',
  'or(dedup_details->>manual_hold.is.null,dedup_details->>manual_hold.eq.false)',
  'or(enriched_data->>manual_hold.is.null,enriched_data->>manual_hold.eq.false)',
  'or(enriched_data->>manual_review_required.is.null,enriched_data->>manual_review_required.eq.false)',
].join(',')
