import { workBudget, boundedBatch } from '../_shared/work-budget.ts'
import { getServiceClient, jsonResponse, errorResponse, corsResponse, requireInternalOrAdmin } from '../_shared/supabase-client.ts'
import type { SourceAdapter, RawItem, NormalizedItem, AdapterConfig } from '../_shared/source-adapter.ts'
import { writeToStaging } from '../_shared/source-adapter.ts'
import { withErrorReporting } from '../_shared/report-api-error.ts'
import { parseEvent, type LnEvent } from '../_shared/lgbtnetwork-parse.ts'

// ============================================================
// Source: lgbtnetwork.org — the NY LGBT Network calendar (EventON)
//
// The only US source among the ten and the largest by count (2,380 events),
// but by far the lowest yield. Three measured facts shape this function.
//
// 1. THE LIST HAS NO DATES, so every event needs its own detail fetch. 2,380
//    of them. The list IS cheap (48 JSON pages), so the crawl is made
//    incremental: ids already present in event_sources or ingestion_staging are
//    skipped before any detail page is requested. After the first pass a run
//    costs the list plus the handful of genuinely new events.
//
// 2. THE HOST RATE-LIMITS. Measured: eight rapid sequential requests return
//    403, 403, 403… ; at 700 ms spacing it recovers to 202 and serves real
//    content. An unthrottled sweep lost 46 of 86 pages to 403 — and because
//    those look like ordinary fetch failures, the loss reads as "the source has
//    no data" rather than "we asked too fast". Hence DELAY_MS and a single
//    retry, and hence a batch cap: 250 pages x 700 ms is ~3 min, inside the
//    function's budget, and the backlog drains over several runs.
//
// 3. ONLY ~15% OF EVENTS HAVE A USABLE CITY. The parser drops the rest rather
//    than staging rows that pipeline-validate would reject with E_NO_LOCATION —
//    see _shared/lgbtnetwork-parse.ts for why their locations cannot be
//    recovered safely (upstream's own coordinates put the Queens centre in
//    Phoenix, Arizona). Expect roughly 350 events from the full corpus, all of
//    them with a real address, rather than 2,380 of which 85% are rejected.
//
// EVENTS ONLY. `at_biz_dir` (103 rows) is a general business directory — it
// contains a marketing agency — so it is not a queer venue list and is not
// staged here.
// ============================================================

const BASE = 'https://lgbtnetwork.org'
// An honest bot UA, NOT a browser one. Since about 2026-12-10 the host resets
// the connection (HTTP/2 PROTOCOL_ERROR, no status at all) for any request that
// claims to be Chrome, on both the WP REST list and the detail pages, while the
// same URLs answer 200 to a bot UA, a Deno UA or no UA. A Chrome UA from a
// non-Chrome TLS client is what bot filters look for. Three nightly runs failed
// with "listing requests failed" and the job auto-paused. The 403s described
// below are still rate-based and still handled by DELAY_MS.
const UA = 'QueerGuideBot/1.0 (+https://queer.guide)'
const DELAY_MS = 700

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** See source-display-magazin for why `location` is widened separately. */
type StagedItem = Omit<NormalizedItem, 'location'> &
  Record<string, unknown> & {
    location?: NonNullable<NormalizedItem['location']> & Record<string, unknown>
  }

async function getText(url: string, budget: ReturnType<typeof workBudget>, retry = true): Promise<string | null> {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html' }, signal: budget.signal() })
  if (res.ok) return await res.text()
  // A 403 here means we asked too fast, not that the page is gone.
  if (res.status === 403 && retry) {
    await sleep(DELAY_MS * 3)
    return getText(url, budget, false)
  }
  return null
}

/**
 * The WP REST list: ids, slugs and links, no dates.
 *
 * A 2xx HERE DOES NOT MEAN JSON. Under rate limiting this host serves an HTML
 * challenge page with a 2xx status, so `res.ok` is satisfied and `res.json()`
 * throws — which killed an entire production run before any row was staged.
 * Same shape as the detail-page 403/202 behaviour, and the same shape as
 * gaybasel's 200-with-a-shell: on these hosts the status code is not evidence
 * about the body. Content-type is checked, the parse is guarded, and an HTML
 * body is treated as backpressure rather than as data.
 *
 * The walk also stops as soon as it has enough UNSEEN ids. Walking all 48 pages
 * before fetching a single detail page put the run near the pg_net timeout for
 * no benefit — after the first backfill almost every id is already known.
 */
async function fetchList(cap: number, skip: Set<string>, budget: ReturnType<typeof workBudget>): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = []
  let unseen = 0
  let failures = 0
  let totalPages = 1
  let firstPage = 1
  // Visit a different list window each day. Undated rows do not enter staging,
  // so starting at page 1 forever would starve the rest of this calendar.
  for (let step = 0; step < 3; step++) {
    if (!budget.canStart(30000)) break
    const page = step === 0 ? 1 : 1 + ((firstPage - 1 + step - 1) % totalPages)
    let res: Response
    try {
      res = await fetch(
        `${BASE}/wp-json/wp/v2/ajde_events?per_page=50&page=${page}&orderby=date&order=desc`,
        { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: budget.signal() },
      )
    } catch { failures++; break }
    if (!res.ok) {
      failures++
      if (res.status !== 403) break
      await sleep(DELAY_MS * 3) // rate limited — one polite retry, then give up
      continue
    }
    if (!/json/i.test(res.headers.get('content-type') ?? '')) {
      failures++
      // An HTML body with a 2xx is this host saying "slow down".
      await res.body?.cancel()
      await sleep(DELAY_MS * 3)
      continue
    }
    let rows: Record<string, unknown>[]
    try {
      rows = await res.json() as Record<string, unknown>[]
    } catch {
      failures++; break // malformed despite the content-type; do not kill the run
    }
    if (!Array.isArray(rows) || !rows.length) break
    if (step === 0) {
      totalPages = Math.max(1, Number(res.headers.get('x-wp-totalpages') ?? 1))
      firstPage = 1 + (Math.floor(Date.now() / 86400000) % totalPages)
      if (firstPage !== 1) continue
    } else if (step === 1 && firstPage === 1) continue
    out.push(...rows)
    unseen += rows.filter((r) => !skip.has(String(r.id))).length
    // Enough new work for this batch, or the corpus is exhausted.
    if (totalPages === 1 || unseen >= cap) break
  }
  if (!out.length && failures) throw new Error('LGBT Network listing requests failed')
  return out
}

/**
 * Ids already seen, so a run does not re-fetch the corpus. Mirrors
 * `knownSourceIds` in scraper/scripts/gaycities-sync.ts: the union of committed
 * provenance and anything still sitting in staging.
 */
async function knownIds(supabase: ReturnType<typeof getServiceClient>): Promise<Set<string>> {
  const seen = new Set<string>()
  for (const q of [
    supabase.from('event_sources').select('source_entity_id').eq('source_slug', 'lgbtnetwork').limit(5000),
    supabase.from('ingestion_staging').select('source_entity_id').eq('source_name', 'lgbtnetwork').limit(5000),
  ]) {
    const { data } = await q
    for (const r of (data ?? []) as { source_entity_id: string | null }[]) {
      if (r.source_entity_id) seen.add(r.source_entity_id)
    }
  }
  return seen
}

function makeAdapter(skip: Set<string>, budget: ReturnType<typeof workBudget>, stats: { attempted: number; failed: number; deferred: number }): SourceAdapter {
  return {
    name: 'lgbtnetwork',
    entityType: 'event',

    async fetch(config: AdapterConfig): Promise<RawItem[]> {
      const list = (await fetchList(config.batchSize, skip, budget)).filter((r) => !skip.has(String(r.id)))
      const items: RawItem[] = []
      let examined = 0
      for (const row of list) {
        if (examined >= config.batchSize || !budget.canStart()) break
        examined++
        stats.attempted++
        const html = await getText(String(row.link), budget).catch(() => null)
        await sleep(DELAY_MS)
        if (!html) { stats.failed++; continue }
        // null = no date, or no usable city (see the parse module).
        const parsed = parseEvent(html, { id: row.id, slug: row.slug, link: row.link })
        if (parsed) items.push({ sourceId: parsed.id, data: parsed as unknown as Record<string, unknown> })
      }
      stats.deferred = Math.max(0, list.length - examined)
      return items
    },

    getSourceId: (raw) => String(raw.sourceId),

    normalize(raw: RawItem): NormalizedItem {
      const e = raw.data as unknown as LnEvent
      const item: StagedItem = {
        entityType: 'event',
        sourceId: e.id,
        sourceName: 'lgbtnetwork',
        name: e.title,
        title: e.title,
        description: e.description ?? undefined,
        // Flat 'other': title inference mislabels 26 youth events as `drag` on
        // this corpus. See the parse module's header.
        event_type: e.eventType,
        start_date: e.start,
        end_date: e.end,
        dates: { start: e.start, end: e.end ?? undefined },
        venue_name: e.venueName,
        website: e.url,
        ticket_url: e.url,
        location: {
          address: e.street ?? undefined,
          city: e.city ?? undefined,
          state: e.state ?? undefined,
          postal_code: e.postal ?? undefined,
          // Always beside `city`: commit resolves country first and scopes the
          // city lookup by it. Long Island town names are exactly the kind that
          // collide with same-named places elsewhere.
          country: e.country ?? undefined,
          timezone: 'America/New_York',
        },
        images: e.image ? [e.image] : [],
        tags: ['lgbtq'],
        urls: [e.url],
        metadata: { source: 'lgbtnetwork', url: e.url, wp_id: e.id },
      }
      return item
    },
  }
}

Deno.serve(withErrorReporting('source-lgbtnetwork', async (req) => {
  if (req.method === 'OPTIONS') return corsResponse(req)
  const _auth = await requireInternalOrAdmin(req, getServiceClient()); if (_auth instanceof Response) return _auth
  const supabase = getServiceClient()
  try {
    const body = await req.json().catch(() => ({}))
    const config: AdapterConfig = {
      // Bound attempted pages, not the small subset with usable event data.
      batchSize: boundedBatch(body.limit ?? body.batch_size, 25, 30),
      dryRun: body.dry_run ?? body.dryRun ?? false,
      pipelineRunId: body.pipeline_run_id,
      nodeId: body.node_id,
    }

    const skip = body.refetch_all ? new Set<string>() : await knownIds(supabase)
    const stats = { attempted: 0, failed: 0, deferred: 0 }
    const adapter = makeAdapter(skip, workBudget(), stats)
    const rawEvents = await adapter.fetch(config)

    if (config.dryRun) {
      return jsonResponse({
        success: stats.failed === 0,
      fetch: stats,
        items: rawEvents.length,
        known_skipped: skip.size,
        dry_run: true,
        sample: rawEvents.slice(0, 3).map((r) => adapter.normalize(r)),
      }, 200, req)
    }

    const events = await writeToStaging(supabase, adapter, rawEvents, { ...config, targetTable: 'events' })

    return jsonResponse({
      success: stats.failed === 0,
      fetch: stats,
      items: events,
      items_total: rawEvents.length,
      items_processed: events,
      items_succeeded: events,
      items_failed: stats.failed,
      known_skipped: skip.size,
      events,
    }, 200, req)
  } catch (error) {
    return errorResponse((error as Error).message, 500, req)
  }
}))
