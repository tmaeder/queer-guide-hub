import { classifyHttpStatus, isDeadLink, type LinkStatus } from '../_shared/link-health.ts'
import type { ExtractedProduct } from '../_shared/marketplace-extract.ts'

/**
 * One bounded pass. On 2026-12-16 and 12-23 the function was killed after ~20 s
 * with "CPU Time exceeded": it parsed up to 60 product pages of ~500 KB each.
 * Waiting on the network is free there, parsing HTML is not, so what bounds a
 * run is the amount of HTML it parses. Rows it does not reach keep their old
 * link_checked_at and are first in line next time.
 */
export interface EnrichLimits {
  timeoutMs: number
  /** A larger page is not parsed at all. */
  maxPageBytes: number
  /** HTML parsed per run. */
  maxRunBytes: number
  runBudgetMs: number
}

export const LIMITS: EnrichLimits = { timeoutMs: 12_000, maxPageBytes: 1_000_000, maxRunBytes: 2_000_000, runBudgetMs: 60_000 }
export const MIN_DESC_LEN = 50

export interface Listing {
  id: string
  external_url: string | null
  affiliate_url: string | null
  description: string | null
  images: string[] | null
}

export interface EnrichDeps {
  fetcher: typeof fetch
  extract: (html: string, url: string) => ExtractedProduct
  /** Resolves to an error message, or null when the row was written. */
  write: (id: string, update: Record<string, unknown>) => Promise<string | null>
  now?: () => number
  limits?: EnrichLimits
  dryRun?: boolean
}

export interface EnrichReport {
  items_total: number
  items_processed: number
  items_succeeded: number
  items_failed: number
  items_deferred: number
  verified: number
  desc_filled: number
  img_filled: number
  dead: number
  fetch_fail: number
  too_large: number
  no_gain: number
  write_failed: number
  stopped_by: 'time' | 'html_budget' | null
  errors: string[]
}

export type Page =
  | { kind: 'html'; html: string; bytes: number; status: LinkStatus }
  | { kind: 'none'; reason: 'timeout' | 'http' | 'not_html' | 'too_large'; bytes: number; status: LinkStatus }

export async function fetchPage(url: string, fetcher: typeof fetch, limits: EnrichLimits): Promise<Page> {
  const controller = new AbortController()
  // Covers the body too: a server that sends headers and then stalls is a timeout.
  const timer = setTimeout(() => controller.abort(), limits.timeoutMs)
  let bytes = 0
  try {
    const resp = await fetcher(url, {
      method: 'GET', redirect: 'follow', signal: controller.signal,
      headers: { 'User-Agent': 'QueerGuide-MarketplaceEnrich/1.0 (+https://queer.guide/about)', Accept: 'text/html,application/xhtml+xml' },
    })
    const status = classifyHttpStatus(resp.status)
    const html = /html/i.test(resp.headers.get('content-type') ?? '')
    if (!resp.ok || !html || !resp.body) {
      await resp.body?.cancel()
      return { kind: 'none', reason: resp.ok ? 'not_html' : 'http', bytes, status }
    }
    if (Number(resp.headers.get('content-length') ?? 0) > limits.maxPageBytes) {
      await resp.body.cancel()
      return { kind: 'none', reason: 'too_large', bytes, status }
    }
    const reader = resp.body.getReader()
    const decoder = new TextDecoder()
    let text = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > limits.maxPageBytes) {
        await reader.cancel()
        return { kind: 'none', reason: 'too_large', bytes, status }
      }
      text += decoder.decode(value, { stream: true })
    }
    return { kind: 'html', html: text + decoder.decode(), bytes, status }
  } catch {
    return { kind: 'none', reason: 'timeout', bytes, status: 'timeout' }
  } finally {
    clearTimeout(timer)
  }
}

export async function enrichListings(listings: Listing[], deps: EnrichDeps): Promise<EnrichReport> {
  const limits = deps.limits ?? LIMITS
  const now = deps.now ?? Date.now
  const started = now()
  let parsed = 0
  const r: EnrichReport = {
    items_total: listings.length, items_processed: 0, items_succeeded: 0, items_failed: 0, items_deferred: 0,
    verified: 0, desc_filled: 0, img_filled: 0, dead: 0, fetch_fail: 0, too_large: 0, no_gain: 0, write_failed: 0,
    stopped_by: null, errors: [],
  }

  for (const listing of listings) {
    // One more page may take a full timeout; start it only if that still fits.
    if (now() - started + limits.timeoutMs > limits.runBudgetMs && r.items_processed > 0) { r.stopped_by = 'time'; break }
    if (parsed >= limits.maxRunBytes) { r.stopped_by = 'html_budget'; break }
    r.items_processed++

    const at = new Date(now()).toISOString()
    const raw = listing.external_url?.trim() || listing.affiliate_url?.trim()
    const page: Page = raw
      ? await fetchPage(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`, deps.fetcher, limits)
      : { kind: 'none', reason: 'http', bytes: 0, status: 'unknown' }
    parsed += page.kind === 'html' ? page.bytes : 0

    // link_checked_at is the resume cursor and is stamped on every visit.
    // last_verified_at claims the product was seen, so only a product page sets it.
    const update: Record<string, unknown> = { link_health: page.status, link_checked_at: at }
    let dead = isDeadLink(page.status)
    let verified = false, desc = false, images = false

    if (page.kind === 'html') {
      const product = deps.extract(page.html, raw!)
      if (product.notFound && !product.hasProductSchema) {
        // HTTP 200 with a "no longer available" page and no product on it.
        dead = true
        update.link_health = 'broken'
      } else if (product.hasProductSchema) {
        verified = true
        update.last_verified_at = at
        const text = product.description?.trim() ?? ''
        if ((listing.description ?? '').trim().length < MIN_DESC_LEN && text.length >= MIN_DESC_LEN) {
          update.description = text
          desc = true
        }
        if (!listing.images?.length && product.images.length) {
          update.images = product.images
          images = true
        }
      }
    }
    if (dead) update.status = 'inactive'

    const failure = deps.dryRun ? null : await deps.write(listing.id, update)
    if (failure !== null) {
      r.write_failed++
      r.items_failed++
      if (r.errors.length < 5) r.errors.push(`${listing.id}: ${failure}`)
      continue
    }
    // Counted after the write, so a report never claims a change that was not stored.
    if (dead) r.dead++
    if (verified) r.verified++
    if (desc) r.desc_filled++
    if (images) r.img_filled++
    if (page.kind === 'none' && !dead) {
      if (page.reason === 'too_large') r.too_large++
      else r.fetch_fail++
      r.items_failed++
    } else {
      if (!dead && !desc && !images) r.no_gain++
      r.items_succeeded++
    }
  }
  r.items_deferred = listings.length - r.items_processed
  return r
}
