// ============================================================
// Source: agenda feeds — the registry-driven importer for small queer event
// calendars. See _shared/agenda-feeds.ts for the adapters and the duplicate
// rules; the calendars themselves are rows in public.event_agenda_feeds.
//
// ROUND ROBIN, NOT ALL-AT-ONCE. One invocation works the feeds whose
// last_run_at is oldest (and older than their min_interval_hours), stops
// starting new feeds once budget_ms is spent, and records per-feed status on
// the feed row. The cron fires hourly, so every feed is visited about daily
// and a slow site (Browser Rendering, 21 API pages) cannot starve the rest.
//
// A FEED FAILURE NEVER HIDES. Each feed's outcome is written to
// event_agenda_feeds.last_status / last_error / last_event_count, and the run
// summary lists every feed it touched. A feed that keeps failing (a bot wall
// the renderer cannot pass) reads as `error` there rather than as an empty,
// healthy-looking calendar.
//
// Body: { feeds?: string[], dry_run?: boolean, force?: boolean,
//         budget_ms?: number, max_feeds?: number }
//   feeds  — run exactly these slugs (ignores min_interval_hours)
//   config_override — with `feeds` only: merged over each feed's config for
//           this run (e.g. a tribe start_date/end_date slice to backfill an
//           archive). Such a run does not write the feed's status row, so a
//           one-off slice never reads as the calendar's daily result.
//   force  — llm_page: re-ask the model even if the page text is unchanged
//   budget_ms — no NEW feed starts after this (capped at 40 s). The edge
//           gateway abandons a request after 150 s without a response
//           (504 IDLE_TIMEOUT, measured on the first production run), and one
//           feed can take ~70 s (Browser Rendering + parallel model calls), so
//           40 s + one feed stays inside it (staging also stops at 125 s and
//           a feed with rows left is marked 'partial' and stays due).
//           A larger value is ignored.
// ============================================================

import { getServiceClient, jsonResponse, errorResponse, corsResponse, requireInternalOrAdmin } from '../_shared/supabase-client.ts'
import type { SourceAdapter, RawItem, NormalizedItem } from '../_shared/source-adapter.ts'
import { validateEventSourceContract } from '../_shared/event-source-contract.ts'
import { withErrorReporting } from '../_shared/report-api-error.ts'
import { parseIcs } from '../_shared/ics-parse.ts'
import { extractJsonLdEvents, extractJsonLdPlaces } from '../_shared/jsonld-event.ts'
import { extractContent } from '../_shared/extract-client.ts'
import { llmChatCompletion } from '../_shared/llm-client.ts'
import { consumeLlmBudget } from '../_shared/llm-budget.ts'
import { extractJsonCandidates, parseJsonObject } from '../_shared/json-extract.ts'
import { htmlToText } from '../_shared/ics-parse.ts'
import { firecrawlScrape, firecrawlPage } from '../_shared/firecrawl.ts'
import {
  type AgendaEvent, type AgendaFeed, type AgendaVenue, type LlmEventRow,
  parseTribePage, parseSociableKit, icsToAgenda, jsonLdToAgenda, itemListUrls,
  listingLinks, listingPageUrl, placeToAgendaVenue, chunkByEncodedLength,
  llmRowsToAgenda, chunkText, LLM_SYSTEM, normalizeAgendaEvent, normalizeAgendaVenue, sourceNameFor,
  guidleOfferUrls, parseOdsRecords, isQueerEvent, collapseDailyRun, parseVisitBerlin,
} from '../_shared/agenda-feeds.ts'
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.50.5'
import { flagSeriesAnomalies } from '../_shared/series-anomaly.ts'
import { knownSourceAnomaly } from './known-source-anomalies.ts'
import { parseSquarespaceSource } from './squarespace-source.ts'
import { BRUSSELS_FEED, scanBrussels } from '../_shared/visit-brussels.ts'

const UA = 'Mozilla/5.0 (compatible; QueerGuideBot/1.0; +https://queer.guide)'
const BROWSER_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36'
const LLM_CALLER = 'source-agenda-feeds'
const LLM_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast'

interface FeedRow extends AgendaFeed {
  enabled: boolean
  min_interval_hours: number
  last_run_at: string | null
  last_content_hash: string | null
  last_status: string | null
}

interface FeedResult {
  feed: string
  adapter: string
  status: 'ok' | 'unchanged' | 'partial' | 'error' | 'skipped'
  events_found: number
  venues_found: number
  staged: number
  dropped?: number
  llm_chunks?: number
  /** jsonld_links: detail pages left unread (time budget or max_pages). */
  truncated?: boolean
  /** Visit Brussels cycle total, only written when the complete scan succeeds. */
  brussels_total?: number
  error?: string
}

async function getText(url: string, accept = 'text/html', browserUa = false): Promise<string> {
  const res = await fetch(url, {
    headers: { 'User-Agent': browserUa ? BROWSER_UA : UA, Accept: accept },
    signal: AbortSignal.timeout(30_000),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`)
  return await res.text()
}

/** Read only this exact publisher's raw HTML with a hard byte/time cap.
 * A bot wall or missing structured binding is a source error, not permission
 * to invoke the LLM or a new paid scraping provider.
 */
async function getBrusselsHtml(url: string): Promise<string> {
  const parsed = new URL(url)
  if (parsed.origin !== 'https://www.visit.brussels' ||
      !/^\/en\/visitors\/(?:what-to-do\/lgbtqia\/the-events|agenda\/event-detail\.[\p{L}\p{N}_-]{1,240}\.\d{1,20})$/u.test(decodeURIComponent(parsed.pathname)) ||
      parsed.search || parsed.hash || parsed.username || parsed.password) throw new Error('invalid Visit Brussels source URL')
  const res = await fetch(url, {
    headers: { 'User-Agent': BROWSER_UA, Accept: 'text/html' },
    redirect: 'error',
    signal: AbortSignal.timeout(12_000),
  })
  const cap = 6 * 1024 * 1024
  if (!res.ok || !res.body || !res.headers.get('content-type')?.includes('text/html') ||
      Number(res.headers.get('content-length') ?? 0) > cap) {
    await res.body?.cancel()
    throw new Error(`Visit Brussels raw HTML unavailable (HTTP ${res.status})`)
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let bytes = 0
  let html = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > cap) throw new Error('Visit Brussels HTML exceeds body limit')
      html += decoder.decode(value, { stream: true })
    }
    return html + decoder.decode()
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

async function getJson(url: string): Promise<unknown> {
  const body = await getText(url, 'application/json')
  try {
    return JSON.parse(body)
  } catch {
    // A bot wall or maintenance page answers 200 with HTML; that is a failure,
    // not "zero events".
    throw new Error(`non-JSON response for ${url}`)
  }
}

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

// ------------------------------------------------------------ per-adapter fetch

async function fetchTribe(feed: AgendaFeed): Promise<{ events: AgendaEvent[]; venues: AgendaVenue[] }> {
  const origin = new URL(feed.url).origin
  const maxPages = feed.config.max_pages ?? 40
  const events: AgendaEvent[] = []
  const venues = new Map<string, AgendaVenue>()
  const day = (offsetYears: number) => {
    const d = new Date()
    d.setUTCFullYear(d.getUTCFullYear() + offsetYears)
    return d.toISOString().slice(0, 10)
  }
  const first = new URL(`${origin}/wp-json/tribe/events/v1/events`)
  first.searchParams.set('per_page', '50')
  first.searchParams.set('page', '1')
  first.searchParams.set('start_date', feed.config.start_date ?? day(0))
  first.searchParams.set('end_date', feed.config.end_date ?? day(5))
  if (feed.config.tribe_categories) first.searchParams.set('categories', feed.config.tribe_categories)
  let next: string | null = first.toString()
  for (let page = 0; next && page < maxPages; page++) {
    const json = await getJson(next) as { next_rest_url?: string }
    const parsed = parseTribePage(json, feed)
    events.push(...parsed.events)
    for (const v of parsed.venues) venues.set(v.id, v)
    next = typeof json?.next_rest_url === 'string' ? json.next_rest_url : null
    // The API's next_rest_url drops `categories` (measured on nowtoronto.com:
    // page 1 filtered, pages 2+ the whole city calendar), so carry it over.
    if (next && feed.config.tribe_categories) {
      const u = new URL(next)
      u.searchParams.set('categories', feed.config.tribe_categories)
      next = u.toString()
    }
  }
  return { events, venues: [...venues.values()] }
}

/** visitBerlin's Drupal listing: pages ?page=0.. until one adds no new card. */
async function fetchVisitBerlin(feed: AgendaFeed): Promise<AgendaEvent[]> {
  const seen = new Map<string, AgendaEvent>()
  for (let n = 1; n <= (feed.config.max_list_pages ?? 6); n++) {
    const html = await getText(listingPageUrl(feed.url, 'page', n, 0), 'text/html', true)
    const before = seen.size
    for (const e of parseVisitBerlin(html, feed)) seen.set(e.id, e)
    if (seen.size === before) break
  }
  return [...seen.values()]
}

/**
 * guidle: the portal search API filtered by `config.guidle_filter`, then each
 * event's own page for its JSON-LD (time, venue, address — the list carries
 * only a date and a town).
 */
async function fetchGuidle(feed: AgendaFeed): Promise<AgendaEvent[]> {
  const filter = feed.config.guidle_filter
  if (!filter) throw new Error('guidle needs config.guidle_filter')
  const api = 'https://www.guidle.com/api/rest/2.0/portals/search-offers/1117461845?portalName=guidle&pageOfferId=1117461855&sectionId=938&language=de'
  const urls: string[] = []
  for (let page = 1; page <= (feed.config.max_pages ?? 10); page++) {
    const r = guidleOfferUrls(await getJson(`${api}&currentPageNumber=${page}&filters=${encodeURIComponent(filter)}`))
    urls.push(...r.urls)
    if (!r.more) break
  }
  const notBefore = new Date(Date.now() - 86_400_000)
  const events: AgendaEvent[] = []
  for (let i = 0; i < urls.length; i += 6) {
    const pages = await Promise.allSettled(urls.slice(i, i + 6).map((u) => getText(u, 'text/html', true)))
    pages.forEach((r, j) => {
      if (r.status !== 'fulfilled') return
      const found = collapseDailyRun(extractJsonLdEvents(r.value, urls[i + j], notBefore).map((e) => jsonLdToAgenda(e, feed)))
      for (const ae of found) {
        if (found.length > 1) ae.id = `${ae.id}#${ae.start}`
        events.push(ae)
      }
    })
  }
  return events
}

/** opendatasoft: the records API with `config.ods_where`, 100 per page. */
async function fetchOds(feed: AgendaFeed): Promise<AgendaEvent[]> {
  const events: AgendaEvent[] = []
  for (let offset = 0; offset < 1000; offset += 100) {
    const u = new URL(feed.url)
    u.searchParams.set('limit', '100')
    u.searchParams.set('offset', String(offset))
    if (feed.config.ods_where) u.searchParams.set('where', feed.config.ods_where)
    const json = await getJson(u.toString()) as { results?: unknown[] }
    events.push(...parseOdsRecords(json, feed))
    if ((json.results ?? []).length < 100) break
  }
  return events
}

async function fetchSquarespace(feed: AgendaFeed): Promise<AgendaEvent[]> {
  const u = new URL(feed.url)
  u.searchParams.set('format', 'json')
  return parseSquarespaceSource(await getJson(u.toString()), feed)
}

async function fetchSociableKit(feed: AgendaFeed): Promise<AgendaEvent[]> {
  return parseSociableKit(await getJson(feed.url), feed)
}

/**
 * An HTML page linking one .ics per event (HOSI Wien's calendar). Each file's
 * UID is regenerated on every request there, so the event key is the link
 * plus the occurrence date, which is stable across runs.
 */
async function fetchIcsLinks(feed: AgendaFeed, pattern: string): Promise<AgendaEvent[]> {
  const page = await getText(feed.url, 'text/html', true)
  const links = listingLinks(page, feed.url, pattern).slice(0, feed.config.max_pages ?? 150)
  const cutoff = Date.now() - 86_400_000
  const out: AgendaEvent[] = []
  for (let i = 0; i < links.length; i += 6) {
    const bodies = await Promise.allSettled(links.slice(i, i + 6).map((u) => getText(u, 'text/calendar')))
    bodies.forEach((r, j) => {
      if (r.status !== 'fulfilled' || !r.value.includes('BEGIN:VCALENDAR')) return
      for (const e of parseIcs(r.value).events) {
        if (Date.parse(e.end?.iso ?? e.start.iso) < cutoff) continue
        out.push({ ...icsToAgenda(e, feed), id: `ics-${links[i + j]}::${e.start.iso.slice(0, 10)}`, url: feed.url })
      }
    })
  }
  return out
}

async function fetchIcs(feed: AgendaFeed): Promise<AgendaEvent[]> {
  if (feed.config.ics_link_pattern) return fetchIcsLinks(feed, feed.config.ics_link_pattern)
  const body = await getText(feed.url, 'text/calendar')
  // Name what came back instead: a bot wall and a moved feed need different fixes.
  if (!body.includes('BEGIN:VCALENDAR')) throw new Error(`response is not an iCalendar document (${body.length} bytes): ${body.slice(0, 160).replace(/\s+/g, ' ')}`)
  const { events, unsupported } = parseIcs(body)
  for (const u of unsupported) console.warn(`agenda ${feed.slug}: unsupported RRULE on ${u.uid}: ${u.reason}`)
  const cutoff = Date.now() - 86_400_000
  return events
    .filter((e) => Date.parse(e.end?.iso ?? e.start.iso) >= cutoff)
    .map((e) => icsToAgenda(e, feed))
}

async function fetchJsonLdItemList(feed: AgendaFeed): Promise<AgendaEvent[]> {
  const listing = await getText(feed.url, 'text/html', true)
  const found = itemListUrls(listing, feed.url)
  // A paginated search (Eventbrite ?page=2): walk until a page adds no new link.
  if (feed.config.page_param) {
    for (let n = 2; n <= (feed.config.max_list_pages ?? 5); n++) {
      const more = itemListUrls(await getText(listingPageUrl(feed.url, feed.config.page_param, n, feed.config.page_base), 'text/html', true).catch(() => ''), feed.url)
        .filter((u) => !found.includes(u))
      if (!more.length) break
      found.push(...more)
    }
  }
  const urls = found.slice(0, feed.config.max_pages ?? 150)
  const notBefore = new Date(Date.now() - 86_400_000)
  // No ItemList: the listing page carries the events itself.
  if (!urls.length) return extractJsonLdEvents(listing, feed.url, notBefore).map((e) => jsonLdToAgenda(e, feed))
  const out: AgendaEvent[] = []
  const seen = new Set<string>()
  // Small, sequential batches: these are a magazine's own pages, not an API.
  for (let i = 0; i < urls.length; i += 4) {
    const batch = await Promise.allSettled(urls.slice(i, i + 4).map((u) => getText(u, 'text/html', true)))
    batch.forEach((r, j) => {
      if (r.status !== 'fulfilled') return
      for (const e of extractJsonLdEvents(r.value, urls[i + j], notBefore)) {
        const ae = jsonLdToAgenda(e, feed)
        if (seen.has(ae.id)) continue
        seen.add(ae.id)
        out.push(ae)
      }
    })
  }
  return out
}

/**
 * A listing page (optionally paginated with `page_param`) whose detail pages
 * each publish their own JSON-LD: an Event, or a Place for venue directories.
 * Listing pages are walked until one adds no new link. Detail pages are read
 * six at a time within a time budget; a feed cut short by the budget reports
 * `truncated` so a shrinking count is never read as the source shrinking.
 */
async function fetchJsonLdLinks(feed: AgendaFeed): Promise<{ events: AgendaEvent[]; venues: AgendaVenue[]; truncated: boolean }> {
  const pattern = feed.config.link_pattern
  if (!pattern) throw new Error('jsonld_links needs config.link_pattern')
  const maxPages = feed.config.page_param ? (feed.config.max_list_pages ?? 10) : 1
  const links: string[] = []
  const seenLinks = new Set<string>()
  const listings: { html: string; url: string }[] = []
  for (let n = 1; n <= maxPages; n++) {
    const listingUrl = listingPageUrl(feed.url, feed.config.page_param ?? 'page', n)
    const html = await getText(listingUrl, 'text/html', true)
    if (feed.config.listing_events) listings.push({ html, url: listingUrl })
    const fresh = listingLinks(html, feed.url, pattern).filter((u) => !seenLinks.has(u))
    if (!fresh.length) break
    for (const u of fresh) { seenLinks.add(u); links.push(u) }
  }
  const notBefore = new Date(Date.now() - 86_400_000)
  const events: AgendaEvent[] = []
  const venues: AgendaVenue[] = []
  const seen = new Set<string>()
  // A listing that embeds its programme (a place page): each event carries its
  // own detail url, so the url alone is its id; the start is added only when
  // one url carries several dates. Detail pages below read the same event
  // under the same id, so it is kept once.
  for (const l of listings) {
    const found = extractJsonLdEvents(l.html, l.url, notBefore)
    for (const e of found) {
      const ae = jsonLdToAgenda(e, feed)
      if (found.filter((x) => x.url === e.url).length > 1) ae.id = `${ae.id}#${ae.start}`
      if (seen.has(ae.id)) continue
      seen.add(ae.id)
      events.push(ae)
    }
  }
  // An empty listing is a broken page or a changed layout, never "no events".
  if (!links.length && !events.length) throw new Error(`no links matching ${pattern} on ${feed.url}`)
  const urls = links.slice(0, feed.config.max_pages ?? 400)
  const budgetEnd = Date.now() + 80_000
  let truncated = urls.length < links.length
  for (let i = 0; i < urls.length; i += 6) {
    if (Date.now() > budgetEnd) { truncated = true; break }
    const batch = await Promise.allSettled(urls.slice(i, i + 6).map((u) => getText(u, 'text/html', true)))
    batch.forEach((r, j) => {
      if (r.status !== 'fulfilled') return
      const page = urls[i + j]
      // A page can list several dates of one production (qmeet film
      // screenings); each date is its own event, so its id carries the start.
      const found = extractJsonLdEvents(r.value, page, notBefore)
      for (const e of found) {
        const ae = jsonLdToAgenda(e, feed)
        if (found.length > 1) ae.id = `${ae.id}#${ae.start}`
        if (seen.has(ae.id)) continue
        seen.add(ae.id)
        events.push(ae)
      }
      if (feed.config.stage_venues) {
        for (const p of extractJsonLdPlaces(r.value, page)) {
          const v = placeToAgendaVenue(p, feed)
          if (seen.has(v.id)) continue
          seen.add(v.id)
          venues.push(v)
        }
      }
    })
  }
  return { events, venues, truncated }
}

/**
 * Readable text of a calendar page. Order: the self-hosted extract worker
 * (with Browser Rendering when `render`), then Firecrawl for sites behind a
 * bot wall (`firecrawl`, the same path source-gayout uses for Cloudflare 403s),
 * then a plain fetch for server-rendered pages. A page that yields no text is
 * an ERROR for the feed, never "zero events".
 */
async function pageText(feed: AgendaFeed): Promise<string> {
  const render = feed.config.render === true
  if (!feed.config.firecrawl && !feed.config.plain) {
    const ex = await extractContent(getServiceClient(), { url: feed.url, render, timeoutMs: render ? 45_000 : 20_000 })
    if (ex?.markdown && ex.markdown.trim().length > 200) return ex.markdown
  }
  const fcKey = Deno.env.get('FIRECRAWL_API_KEY')
  if ((feed.config.firecrawl || render) && fcKey) {
    const res = await firecrawlScrape(fcKey, { url: feed.url, formats: ['markdown'], onlyMainContent: false, timeout: 40_000, maxAge: 3_600_000 },
      { signal: AbortSignal.timeout(50_000) })
    if (res.ok) {
      const page = firecrawlPage(await res.json())
      if (page.markdown && page.markdown.trim().length > 200) return page.markdown
    } else {
      await res.body?.cancel()
    }
  }
  if (render || feed.config.firecrawl) throw new Error('no readable page text (extract worker and Firecrawl both failed)')
  const html = await getText(feed.url, 'text/html', true)
  const text = htmlToText(html.replace(/<(script|style)\b[\s\S]*?<\/\1\b[^>]*>/gi, ' '))
  if (!text || text.length < 200) throw new Error('page has no readable text')
  return text
}

async function fetchLlmPage(
  supabase: SupabaseClient,
  feed: FeedRow,
  force: boolean,
): Promise<{ events: AgendaEvent[]; dropped: number; chunks: number; hash: string; unchanged: boolean }> {
  const text = await pageText(feed)
  const hash = await sha256(text)
  if (!force && feed.last_content_hash === hash) {
    return { events: [], dropped: 0, chunks: 0, hash, unchanged: true }
  }
  const today = new Date().toISOString().slice(0, 10)
  const chunks = chunkText(text, feed.config.chunk_chars ?? 9_000, feed.config.max_chunks ?? 6)
  const rows: LlmEventRow[] = []
  // Chunks run in parallel: the whole invocation has to answer inside the
  // edge gateway's 150 s idle limit, and sequential 30-60 s model calls do not.
  const askChunk = async (chunk: string): Promise<LlmEventRow[]> => {
    const res = await llmChatCompletion({
      model: LLM_MODEL,
      callerFn: LLM_CALLER,
      contextKey: feed.slug,
      temperature: 0,
      max_tokens: 4000,
      timeoutMs: 45_000,
      messages: [
        { role: 'system', content: LLM_SYSTEM },
        {
          role: 'user',
          content:
            `Today is ${today}. Calendar: ${feed.name} (${feed.url}).` +
            (feed.config.default_city ? ` Events are in or around ${feed.config.default_city} unless the text says otherwise.` : '') +
            (feed.config.hint ? `\n${feed.config.hint}` : '') +
            `\n\nPAGE TEXT:\n${chunk}`,
        },
      ],
    })
    for (const c of extractJsonCandidates(res.content)) {
      const parsed = parseJsonObject(c)
      if (parsed && Array.isArray(parsed.events)) return parsed.events as LlmEventRow[]
    }
    return []
  }
  const budget = await consumeLlmBudget(supabase, LLM_CALLER, chunks.length)
  if (!budget.allowed) throw new Error('daily LLM budget exhausted')
  const used = chunks.length
  const answers = await Promise.allSettled(chunks.map(askChunk))
  const failedChunks = answers.filter((a) => a.status === 'rejected')
  if (failedChunks.length === chunks.length) {
    throw new Error(`every LLM chunk failed: ${(failedChunks[0] as PromiseRejectedResult).reason}`)
  }
  for (const a of answers) if (a.status === 'fulfilled') rows.push(...a.value)
  const { events, dropped } = llmRowsToAgenda(rows, feed, Date.now(), text)
  // Two chunks can repeat one event; identity collapses them.
  const unique = [...new Map(events.map((e) => [e.id, e])).values()]
  return { events: unique, dropped, chunks: used, hash, unchanged: false }
}

// ------------------------------------------------------------ staging

function adapterFor(feed: AgendaFeed, entityType: 'event' | 'venue'): SourceAdapter {
  return {
    name: sourceNameFor(feed),
    entityType,
    fetch: () => Promise.resolve([]),
    getSourceId: (raw) => String(raw.sourceId),
    normalize: (raw: RawItem): NormalizedItem =>
      (entityType === 'event'
        ? normalizeAgendaEvent(raw.data as unknown as AgendaEvent, feed)
        : normalizeAgendaVenue(raw.data as unknown as AgendaVenue, feed)) as unknown as NormalizedItem,
  }
}

async function runFeed(
  supabase: SupabaseClient,
  feed: FeedRow,
  opts: { dryRun: boolean; force: boolean; deadline: number },
): Promise<FeedResult & { sample?: unknown[]; hash?: string }> {
  const result: FeedResult & { sample?: unknown[]; hash?: string } = {
    feed: feed.slug, adapter: feed.adapter, status: 'ok', events_found: 0, venues_found: 0, staged: 0,
  }
  let events: AgendaEvent[]
  let venues: AgendaVenue[] = []
  switch (feed.adapter) {
    case 'tribe': ({ events, venues } = await fetchTribe(feed)); break
    case 'squarespace': events = await fetchSquarespace(feed); break
    case 'ics': events = await fetchIcs(feed); break
    case 'sociablekit': events = await fetchSociableKit(feed); break
    case 'guidle': events = await fetchGuidle(feed); break
    case 'visitberlin': events = await fetchVisitBerlin(feed); break
    case 'opendatasoft': events = await fetchOds(feed); break
    case 'jsonld_itemlist': events = await fetchJsonLdItemList(feed); break
    case 'jsonld_links': {
      const r = await fetchJsonLdLinks(feed)
      events = r.events
      venues = r.venues
      if (r.truncated) result.truncated = true
      break
    }
    case 'llm_page': {
      if (feed.slug === BRUSSELS_FEED) {
        const listing = await getBrusselsHtml(feed.url)
        const r = await scanBrussels(
          listing, getBrusselsHtml, opts.force ? null : feed.last_content_hash,
          Date.now(), Math.min(Date.now() + 35_000, opts.deadline - 30_000),
        )
        events = r.events
        result.dropped = r.dropped
        result.hash = r.hash
        result.brussels_total = r.total
        if (r.partial) { result.status = 'partial'; result.truncated = true }
      } else {
        const r = await fetchLlmPage(supabase, feed, opts.force)
        events = r.events
        result.dropped = r.dropped
        result.llm_chunks = r.chunks
        result.hash = r.hash
        if (r.unchanged) result.status = 'unchanged'
      }
      break
    }
    default: throw new Error(`unknown adapter ${feed.adapter}`)
  }
  // A proven malformed source shape must not refresh or enter staging.
  // This is narrowly scoped; no blanket rejection of long-duration events.
  const rejectedAnomalies = new Map<string, number>()
  events = events.filter((event) => {
    const reason = knownSourceAnomaly(feed, event)
    if (!reason) return true
    rejectedAnomalies.set(reason, (rejectedAnomalies.get(reason) ?? 0) + 1)
    return false
  })
  for (const [reason, count] of rejectedAnomalies) {
    result.dropped = (result.dropped ?? 0) + count
    console.warn(`agenda ${feed.slug}: dropped ${count} malformed occurrences (${reason})`)
  }
  // Calendars that append venue and date to the title ("Treffen - Villa
  // Bernau - 20 Jan. 27 18:30"): strip the matched part, never the whole title.
  if (feed.config.title_strip_pattern) {
    const re = new RegExp(feed.config.title_strip_pattern, 'i')
    for (const e of events) {
      const t = e.title.replace(re, '').trim()
      if (t) e.title = t
    }
  }
  // Calendar entries that are not events (an office closure, opening hours).
  if (feed.config.exclude_title_pattern) {
    const re = new RegExp(feed.config.exclude_title_pattern, 'i')
    const kept = events.filter((e) => !re.test(e.title))
    result.dropped = (result.dropped ?? 0) + (events.length - kept.length)
    events = kept
  }
  if (feed.config.queer_terms_required) {
    const kept = events.filter(isQueerEvent)
    result.dropped = (result.dropped ?? 0) + (events.length - kept.length)
    events = kept
  }
  if (!feed.config.stage_venues) venues = []
  result.events_found = events.length
  result.venues_found = venues.length

  const eventRaws = events.map((e) => ({ sourceId: e.id, data: e as unknown as Record<string, unknown> }))
  const venueRaws = venues.map((v) => ({ sourceId: v.id, data: v as unknown as Record<string, unknown> }))

  if (opts.dryRun) {
    const ea = adapterFor(feed, 'event')
    result.sample = eventRaws.slice(0, 3).map((r) => ea.normalize(r))
    return result
  }
  // A known source id updates its staging row instead of adding a second one:
  // the in-source half of the no-duplicates rule. Done in bulk, because the
  // per-row refresh of writeToStaging(refresh) costs two round trips a row and
  // 360.ch alone has ~1,000 rows.
  // Staging gets 30 s per feed (from now, after the fetch), never past the
  // run's hard deadline.
  const stageDeadline = Math.min(Date.now() + 30_000, opts.deadline)
  for (const [type, list] of [['venue', venueRaws], ['event', eventRaws]] as const) {
    if (!list.length) continue
    const r = await stageBulk(supabase, feed, type, list, stageDeadline)
    result.staged += r.touched
    if (!r.done) {
      result.status = 'partial'
      // The page hash marks "already extracted"; a partial staging must not
      // record it, or the next run would skip the events not yet staged.
      delete result.hash
      break
    }
  }
  return result
}

/** JSON round trip: drops undefined keys so a fresh row compares equal to the stored jsonb. */
function canonical(v: unknown): string {
  const sort = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(sort)
    if (x && typeof x === 'object') {
      return Object.fromEntries(Object.keys(x as object).sort().map((k) => [k, sort((x as Record<string, unknown>)[k])]))
    }
    return x
  }
  return JSON.stringify(sort(JSON.parse(JSON.stringify(v ?? null))))
}

async function stageBulk(
  supabase: SupabaseClient,
  feed: AgendaFeed,
  entityType: 'event' | 'venue',
  raws: RawItem[],
  deadline: number,
): Promise<{ touched: number; done: boolean }> {
  const adapter = adapterFor(feed, entityType)
  const rows = new Map<string, Record<string, unknown>>()
  for (const raw of raws) {
    const sid = adapter.getSourceId(raw)
    if (rows.has(sid)) continue
    const normalized = adapter.normalize(raw)
    if (entityType === 'event') {
      const c = validateEventSourceContract(normalized)
      normalized.metadata = { ...normalized.metadata, source_contract: { version: 1, errors: c.errors, warnings: c.warnings } }
    }
    rows.set(sid, {
      source_type: adapter.name,
      source_name: adapter.name,
      source_entity_id: sid,
      entity_type: entityType,
      target_table: entityType === 'event' ? 'events' : 'venues',
      raw_data: raw.data,
      normalized_data: normalized,
      job_id: '00000000-0000-0000-0000-000000000000',
    })
  }
  if (entityType === 'event') {
    flagSeriesAnomalies(adapter.name, [...rows.values()].map((r) => r.normalized_data as NormalizedItem))
  }
  const ids = [...rows.keys()]
  const existing = new Map<string, { id: string; normalized_data: unknown; disposition: string }>()
  // Chunked by encoded length, not count: ids can be whole URLs (jsonld_links
  // keys qmeet screenings as url#start), and 150 of those overflow the URL
  // PostgREST accepts.
  for (const chunk of chunkByEncodedLength(ids, 150, 6_000)) {
    const { data, error } = await supabase
      .from('ingestion_staging')
      .select('id, source_entity_id, normalized_data, disposition, created_at')
      .eq('source_name', adapter.name)
      .in('source_entity_id', chunk)
      .order('created_at', { ascending: true })
    if (error) throw new Error(`staging lookup failed: ${error.message}`)
    // Ascending, so the newest row per id wins.
    for (const r of data ?? []) existing.set(r.source_entity_id as string, r as { id: string; normalized_data: unknown; disposition: string })
  }
  const fresh = ids.filter((id) => !existing.has(id)).map((id) => rows.get(id)!)
  const changed: Record<string, unknown>[] = []
  for (const [id, prev] of existing) {
    const row = rows.get(id)!
    if (canonical(prev.normalized_data) === canonical(row.normalized_data)) continue
    changed.push({ id: prev.id, raw_data: row.raw_data, normalized_data: row.normalized_data })
  }
  // Writes go through agenda_stage_rows(), which defers the per-row
  // ingestion wake-up (measured 2026-12-20: ~4 s a row over plain REST,
  // because every insert dispatched the ingestion queue) and dispatches once
  // per call. 40 rows a call stays well inside the 8 s statement timeout.
  // A feed that runs out of time is marked 'partial' and stays due.
  let touched = 0
  const BATCH = 40
  for (let i = 0; i < fresh.length; i += BATCH) {
    if (Date.now() > deadline) return { touched, done: false }
    const { data, error } = await supabase.rpc('agenda_stage_rows', { p_inserts: fresh.slice(i, i + BATCH), p_updates: [] })
    if (error) throw new Error(`staging insert failed: ${error.message}`)
    touched += Number((data as { inserted?: number })?.inserted ?? 0)
  }
  for (let i = 0; i < changed.length; i += BATCH) {
    if (Date.now() > deadline) return { touched, done: false }
    const { data, error } = await supabase.rpc('agenda_stage_rows', { p_inserts: [], p_updates: changed.slice(i, i + BATCH) })
    if (error) throw new Error(`staging refresh failed: ${error.message}`)
    touched += Number((data as { updated?: number })?.updated ?? 0)
  }
  return { touched, done: true }
}

Deno.serve(withErrorReporting('source-agenda-feeds', async (req) => {
  if (req.method === 'OPTIONS') return corsResponse(req)
  const supabase = getServiceClient()
  const _auth = await requireInternalOrAdmin(req, supabase); if (_auth instanceof Response) return _auth
  try {
    const body = await req.json().catch(() => ({}))
    const dryRun = body.dry_run === true || body.dryRun === true
    const force = body.force === true
    const budgetMs = Math.min(Number(body.budget_ms) || 40_000, 40_000)
    // Hard stop for staging, well inside the gateway's 150 s idle limit.
    const hardDeadline = Date.now() + 125_000
    const maxFeeds = Math.min(Number(body.max_feeds) || 50, 50)
    const only: string[] | null = Array.isArray(body.feeds) ? body.feeds.map(String) : null
    const override = only && body.config_override && typeof body.config_override === 'object'
      ? body.config_override as Record<string, unknown>
      : null
    const t0 = Date.now()

    const { data, error } = await supabase
      .from('event_agenda_feeds')
      .select('slug, name, url, adapter, config, enabled, min_interval_hours, last_run_at, last_status, last_content_hash')
      .order('last_run_at', { ascending: true, nullsFirst: true })
    if (error) throw new Error(`feed registry: ${error.message}`)

    const now = Date.now()
    const due = (data as FeedRow[]).filter((f) => {
      if (only) return only.includes(f.slug)
      if (!f.enabled) return false
      if (!f.last_run_at || f.last_status === 'partial') return true
      // A feed that errored is retried after 6 h rather than its full interval.
      const hours = f.last_status === 'error' ? Math.min(6, f.min_interval_hours ?? 20) : (f.min_interval_hours ?? 20)
      return now - Date.parse(f.last_run_at) >= hours * 3_600_000
    }).slice(0, maxFeeds)

    const results: FeedResult[] = []
    for (const feed of due) {
      if (Date.now() - t0 > budgetMs) break
      let r: FeedResult & { hash?: string }
      try {
        r = await runFeed(supabase, { ...feed, config: { ...(feed.config ?? {}), ...(override ?? {}) } }, { dryRun, force, deadline: hardDeadline })
      } catch (e) {
        r = { feed: feed.slug, adapter: feed.adapter, status: 'error', events_found: 0, venues_found: 0, staged: 0, error: (e as Error).message.slice(0, 500) }
      }
      results.push(r)
      if (!dryRun && !override) {
        const patch: Record<string, unknown> = {
          last_run_at: new Date().toISOString(),
          last_status: r.status,
          last_error: r.error ?? null,
        }
        if (feed.slug === BRUSSELS_FEED) {
          // A partial slice is not the whole calendar. Only a complete cycle
          // with all detail pages verified updates the source's success/count.
          if (r.status === 'ok') {
            patch.last_event_count = r.brussels_total ?? r.events_found
            patch.last_success_at = new Date().toISOString()
          }
        } else if (r.status !== 'error') {
          patch.last_event_count = r.events_found
          patch.last_success_at = new Date().toISOString()
        }
        // An extraction that found nothing is not trusted as "this page has
        // been read": no hash, so the next run asks again.
        if (r.hash && r.status !== 'error' && (r.events_found > 0 || feed.slug === BRUSSELS_FEED)) patch.last_content_hash = r.hash
        await supabase.from('event_agenda_feeds').update(patch).eq('slug', feed.slug)
      }
    }

    const staged = results.reduce((s, r) => s + r.staged, 0)
    const failed = results.filter((r) => r.status === 'error').length
    return jsonResponse({
      success: failed === 0 || failed < results.length,
      dry_run: dryRun,
      feeds_due: due.length,
      feeds_run: results.length,
      feeds_failed: failed,
      items: staged,
      items_total: results.reduce((s, r) => s + r.events_found + r.venues_found, 0),
      items_processed: staged,
      items_succeeded: staged,
      items_failed: 0,
      elapsed_ms: Date.now() - t0,
      results,
    }, 200, req)
  } catch (error) {
    return errorResponse((error as Error).message, 500, req)
  }
}))
