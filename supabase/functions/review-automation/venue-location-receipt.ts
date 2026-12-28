import { fetchEvidence, sourceUrl } from './evidence.ts'
import type { Context, Evidence } from './policy.ts'

const UUID = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i
const normalise = (v: string) => v.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const detailPath = /^\/goingout\/[^/?#]+\/[^/?#]+\/(\d+)_[^/?#]+\/?$/
type Receipt = { version: number; venue_id: string; review_id: string; review_evidence: string;
  record_updated_at: string; receipt_id: string; payload_hash: string; source_slug: string;
  source_entity_id: string; source_url: string; name: string; city: string; address: string; captured_at: string }

function exactUrl(input: string, providerId: string): URL {
  const url = sourceUrl(input)
  if (url.hostname !== 'spartacus.gayguide.travel' || url.search || url.hash ||
    /%(?:2f|5c|2e|25)/i.test(url.pathname) || detailPath.exec(url.pathname)?.[1] !== providerId) {
    throw new Error('Venue receipt publisher detail URL refused')
  }
  return url
}

/** The server-qualified immutable receipt is not a present-day location claim.
 * Fetch only its exact detail identity, not a guessed domain or the disputed city.
 * JEV may only recommend rerunning the existing invariant; it cannot change a
 * city or dismiss a pending finding on the strength of this receipt. */
export async function recoverVenueLocationReceipt(context: Context, fetcher: typeof fetch = fetch):
  Promise<{ evidence: Evidence[]; errors: string[]; attempted: number }> {
  const empty = { evidence: [], errors: [], attempted: 0 }
  const value = context.related.venue_location_receipt
  if (!value || typeof value !== 'object' || Array.isArray(value)) return empty
  const r = value as Receipt
  const details = context.item.meta?.details as Record<string, unknown> | undefined
  const item = context.item as Record<string, unknown>
  if (context.blocker || context.item.queue_type !== 'general-review' ||
      context.item.meta?.review_type !== 'city_link_conflict' || details?.restricted !== false ||
      details.hard_blocker !== true || !['distant city', 'region conflict', 'non settlement'].includes(String(details.reason)) ||
      ['member_ids','member_count','mapping_source'].some(key => Object.hasOwn(details, key)) ||
      context.candidates.length !== 1 || context.candidates[0].id !== 'recheck' ||
      context.candidates[0].action !== 'recheck' ||
      context.record?.seo_indexable !== true || context.record.review_status !== 'approved' ||
      context.record.category === 'cruising' || context.record.duplicate_of_id != null || context.record.closed_at != null ||
      r.version !== 1 || r.venue_id !== context.record.id || r.review_id !== item.id ||
      !UUID.test(r.venue_id) || !UUID.test(r.review_id) || !UUID.test(r.receipt_id) ||
      r.review_evidence !== details.evidence || !/^[a-f0-9]{32}$/.test(r.review_evidence) ||
      !/^[a-f0-9]{64}$/.test(r.payload_hash) || !Number.isFinite(Date.parse(r.record_updated_at)) ||
      !Number.isFinite(Date.parse(r.captured_at)) || r.source_slug !== 'spartacus' || !/^\d+$/.test(r.source_entity_id) ||
      typeof r.source_url !== 'string' || r.source_url.length > 2048 ||
      typeof r.name !== 'string' || r.name !== context.record.name || normalise(r.name).length < 5 || r.name.length > 160 ||
      typeof r.city !== 'string' || normalise(r.city).length < 2 || r.city.length > 120 ||
      typeof r.address !== 'string' || normalise(r.address).length < 3 || r.address.length > 300) return empty
  let url: URL
  try { url = exactUrl(r.source_url, r.source_entity_id) } catch { return empty }
  try {
    const page = await fetchEvidence(url.href, (input, init) => fetcher(exactUrl(String(input), r.source_entity_id), init))
    const body = ` ${normalise(page.text)} `
    if (!body.includes(` ${normalise(r.name)} `) ||
        !(body.includes(` ${normalise(r.city)} `) || body.includes(` ${normalise(r.address)} `))) {
      return { evidence: [], errors: ['Publisher identity or location claim not corroborated'], attempted: 1 }
    }
    return { evidence: [{ ...page, text: JSON.stringify({
      scope: 'Current provider detail and archived exact source claim only. The linked city is disputed; this is not independent proof of current location or authority to edit, approve, or dismiss. Re-run the invariant only.',
      receipt_id: r.receipt_id, capture_sha256: r.payload_hash, captured_at: r.captured_at,
      archived_city: r.city, archived_address: r.address, current_page: page.text,
    }) }], errors: [], attempted: 1 }
  } catch { return { evidence: [], errors: ['Exact publisher detail unavailable'], attempted: 1 } }
}
