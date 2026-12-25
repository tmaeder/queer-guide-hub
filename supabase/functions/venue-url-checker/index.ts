import { getServiceClient, jsonResponse, errorResponse, corsResponse, requireInternalOrAdmin, boundedInt } from '../_shared/supabase-client.ts'
import { logPipelineError } from '../_shared/pipeline-error-log.ts'
import { probeLinkDetailed, isDeadLink } from '../_shared/link-health.ts'
import { httpStatusSignal, insertSignals, type ExistenceSignal } from '../_shared/existence-probe.ts'

// ============================================================
// Venue URL Checker
// HEAD-requests each venue's website and updates url_status +
// url_checked_at. Runs weekly via pg_cron.
//
// Statuses: ok | redirect | broken | timeout | unknown
// ============================================================

const TIMEOUT_MS    = 8_000
const DEFAULT_BATCH = 500
const DEFAULT_STALE = 30   // re-check after N days
const CONCURRENCY   = 25   // parallel probes — 500/25 × ~2s keeps a run under the edge wall-clock

const hostOf = (u: string) => {
  try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase() } catch { return '' }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return corsResponse(req)
  const supabase = getServiceClient()
  const _auth = await requireInternalOrAdmin(req, supabase); if (_auth instanceof Response) return _auth

  try {
    const body = await req.json().catch(() => ({}))
    const batchSize  = boundedInt(body.batch_size, DEFAULT_BATCH, 2000)
    const staleDays  = Number(body.stale_days  ?? DEFAULT_STALE)
    const dryRun     = body.dry_run ?? false

    // Pick venues whose url hasn't been checked for staleDays, or never
    const staleThreshold = new Date(Date.now() - staleDays * 86_400_000).toISOString()

    const { data: head, error: fetchErr } = await supabase
      .from('venues')
      .select('id, website, booking_url, url_status, url_checked_at')
      // Merged duplicates render nothing; probing them was ~20% of every batch
      // and set needs_attention on rows no reviewer will ever open.
      .is('duplicate_of_id', null)
      // A venue whose only link is a booking page (e.g. misterb&b) is checked
      // through it; url_status then describes that link.
      .or('website.not.is.null,booking_url.not.is.null')
      // No staleness filter in SQL: `is.null OR lt.X` cannot be an index
      // condition, so with nothing due it filtered every venue (1.6-3.9 s,
      // 500s under load). In this order the due rows are always a PREFIX, so
      // reading the first batchSize from venues_url_check_due_idx and dropping
      // the fresh ones in JS returns exactly the same set.
      .order('url_checked_at', { ascending: true, nullsFirst: true })
      .limit(batchSize)

    if (fetchErr) return errorResponse(`load: ${fetchErr.message}`, 500, req)
    const venues = (head ?? []).filter(
      (v) => v.url_checked_at == null || Date.parse(v.url_checked_at as string) < Date.parse(staleThreshold),
    )
    if (!venues || venues.length === 0) {
      return jsonResponse({ success: true, items: 0, message: 'nothing to check' }, 200, req)
    }

    let ok = 0, broken = 0, redirect = 0, timeout = 0, skipped = 0, moved = 0
    const sigs: ExistenceSignal[] = []

    // Probe in concurrent chunks. Sequential probing (1 venue at a time, up to an
    // 8s timeout each) only cleared 200/day — 94% of the catalog was never checked.
    // 25-wide parallelism lets a 500-venue batch finish well within the edge
    // function wall-clock while keeping DB writes spread out (one UPDATE per venue
    // as its probe resolves — no bulk single-statement search-trigger storm).
    const linkOf = (v: { website: unknown; booking_url: unknown }) =>
      ((v.website as string | null)?.trim() || (v.booking_url as string | null)?.trim()) ?? ''
    const checkable = venues.filter((v) => linkOf(v))
    skipped = venues.length - checkable.length

    for (let i = 0; i < checkable.length; i += CONCURRENCY) {
      const chunk = checkable.slice(i, i + CONCURRENCY)
      await Promise.all(chunk.map(async (venue) => {
        const raw = linkOf(venue)
        const url = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`

        // HEAD→GET probe. Only an explicit 404/410 is 'broken'; 401/403/405/429 are
        // 'blocked' (alive, bot-protected), network errors are 'timeout' — neither
        // demotes a venue (false positives previously paused the marketplace cron).
        const { status, finalUrl } = await probeLinkDetailed(url, { timeoutMs: TIMEOUT_MS })
        // Redirects are followed now; a chain that leaves the original host is a
        // MOVE (new domain, or a parked/expired one) — recorded on the existence
        // ledger signal; the stored website is never rewritten from a redirect alone.
        const movedTo = hostOf(finalUrl) !== hostOf(url) ? finalUrl : null
        if (movedTo) moved++
        if (status === 'ok') ok++
        else if (status === 'redirect') redirect++
        else if (status === 'broken') broken++
        else if (status === 'timeout') timeout++

        // Feed the Existence Truth Engine ledger (http_status signal; decision is
        // made later by run_existence_decision, never here).
        const sig = httpStatusSignal('venue', venue.id as string, status)
        if (sig) {
          if (movedTo) {
            sig.details = { ...sig.details, url, final_url: movedTo, moved: true }
            // A 200 on a DIFFERENT domain may be a parking page; it is weak alive evidence.
            if (sig.verdict === 'alive') sig.weight = Math.min(sig.weight, 0.3)
          }
          sigs.push(sig)
        }

        if (!dryRun) {
          const update: Record<string, unknown> = {
            url_status:     status,
            url_checked_at: new Date().toISOString(),
          }
          // Demote ONLY confirmed-dead links (H-4): surface for triage / closure
          // recheck. A dead website never auto-closes a venue alone (the closure
          // engine needs >=2 signals) but it must not sit silently.
          if (isDeadLink(status)) update.needs_attention = true
          await supabase.from('venues').update(update).eq('id', venue.id)
        }
      }))
    }

    if (!dryRun) await insertSignals(supabase, sigs)

    return jsonResponse({
      success:    true,
      items:      venues.length,
      ok, broken, redirect, timeout, skipped, moved,
      dry_run:    dryRun,
    }, 200, req)
  } catch (error) {
    console.error('venue-url-checker:', error)
    await logPipelineError(supabase, 'venue-url-checker', error, { severity: 'warn' })
    return errorResponse((error as Error).message, 500, req)
  }
})
