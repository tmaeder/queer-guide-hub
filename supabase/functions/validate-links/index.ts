import { getCorsHeaders, getServiceClient, requireAdmin } from '../_shared/supabase-client.ts'
import { assertPublicHttpUrl } from '../_shared/ssrf-guard.ts'
import {
  contentLinkHttpStatus, isRequiredContentLink, linkCheckRunSucceeded, mayRemoveContentLink, nextContentLinkCheckCount,
} from '../_shared/content-link-state.ts'
import { boundedBatch, workBudget } from '../_shared/work-budget.ts'

const HEAD_TIMEOUT = 5_000
const GET_TIMEOUT = 10_000
const _MAX_REDIRECTS = 5
const BETWEEN_CHECK_DELAY = 500
const DEFAULT_BATCH_LIMIT = 50

/** Ensure URL has a protocol prefix */
function normalizeUrl(url: string): string {
  if (!url) return url
  const trimmed = url.trim()
  if (!/^https?:\/\//i.test(trimmed)) {
    return `https://${trimmed}`
  }
  return trimmed
}

interface CheckResult {
  status: 'OK' | 'BROKEN' | 'REDIRECT' | 'BLOCKED' | 'TIMEOUT'
  httpStatus: number | null
  finalUrl: string | null
  error: string | null
}

/** Perform HTTP HEAD then GET fallback to check a URL */
async function checkUrl(rawUrl: string): Promise<CheckResult> {
  const url = normalizeUrl(rawUrl)
  if (!url) return { status: 'BROKEN', httpStatus: null, finalUrl: null, error: 'Empty URL' }

  try {
    assertPublicHttpUrl(url)
  } catch {
    // Never request private/loopback/metadata targets. Retain the record for
    // admin review; automatic removal requires a confirmed HTTP404/410.
    return { status: 'BROKEN', httpStatus: null, finalUrl: null, error: 'Blocked unsafe URL (SSRF guard)' }
  }

  try {
    // Try HEAD first (faster, less bandwidth)
    let resp: Response
    try {
      resp = await fetchWithTimeout(url, 'HEAD', HEAD_TIMEOUT)
    } catch (_headErr) {
      // HEAD failed — try GET
      resp = await fetchWithTimeout(url, 'GET', GET_TIMEOUT)
    }

    const httpStatus = resp.status
    const finalUrl = resp.url !== url ? resp.url : null

    // 2xx = OK
    if (httpStatus >= 200 && httpStatus < 300) {
      if (finalUrl) {
        return { status: 'REDIRECT', httpStatus, finalUrl, error: null }
      }
      return { status: 'OK', httpStatus, finalUrl: null, error: null }
    }

    // 3xx redirect (shouldn't happen with redirect: follow, but just in case)
    if (httpStatus >= 300 && httpStatus < 400) {
      return { status: 'REDIRECT', httpStatus, finalUrl: resp.headers.get('location') || finalUrl, error: null }
    }

    // 401/403 = BLOCKED (could be geo-restricted or login-required)
    if (contentLinkHttpStatus(httpStatus) === 'BLOCKED') {
      return { status: 'BLOCKED', httpStatus, finalUrl: null, error: `HTTP ${httpStatus}` }
    }

    // Only a confirmed 404/410 is dead; other errors are transient.
    return { status: contentLinkHttpStatus(httpStatus), httpStatus, finalUrl: null, error: `HTTP ${httpStatus}` }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (msg.includes('timed out') || msg.includes('timeout') || msg.includes('AbortError')) {
      return { status: 'TIMEOUT', httpStatus: null, finalUrl: null, error: 'Request timed out' }
    }
    return { status: 'TIMEOUT', httpStatus: null, finalUrl: null, error: msg.substring(0, 200) }
  }
}

async function fetchWithTimeout(url: string, method: string, timeoutMs: number): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const resp = await fetch(url, {
      method,
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; QueerGuide-LinkChecker/1.0)',
        'Accept': 'text/html,application/xhtml+xml,*/*',
      },
    })
    return resp
  } finally {
    clearTimeout(timer)
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: getCorsHeaders(req) })
  }

  const supabase = getServiceClient()
  const auth = await requireAdmin(req, supabase)
  if (auth instanceof Response) return auth

  try {
    let mode = 'validate'
    let linkIds: string[] | undefined
    let batchLimit = DEFAULT_BATCH_LIMIT

    if (req.method === 'GET') {
      const url = new URL(req.url)
      mode = url.searchParams.get('mode') || 'validate'
      batchLimit = parseInt(url.searchParams.get('batch_limit') ?? '') || DEFAULT_BATCH_LIMIT
    } else {
      const body = await req.json().catch(() => ({}))
      mode = body.mode ?? 'validate'
      linkIds = body.link_ids
      batchLimit = body.batch_limit ?? DEFAULT_BATCH_LIMIT
    }

    console.log(`[validate-links] mode=${mode}, linkIds=${linkIds?.length ?? 'none'}, batchLimit=${batchLimit}`)

    batchLimit = boundedBatch(batchLimit, DEFAULT_BATCH_LIMIT, 50)
    const budget = workBudget(75_000)
    let links: Array<{ id: string; original_url: string; status: string; http_status: number | null; check_count: number | null; content_type: string; field_name: string }>

    if (mode === 'single' && linkIds?.length) {
      // Validate specific links by ID
      const { data, error } = await supabase
        .from('content_links')
        .select('*')
        .in('id', linkIds)
        .neq('status', 'DISMISSED')
      if (error) throw error
      links = data ?? []
    } else if (mode === 'recheck') {
      // Find broken links due for their next scheduled recheck
      const { data, error } = await supabase.rpc('get_links_due_for_recheck', { batch_limit: batchLimit })
      if (error) {
        console.error('[validate-links] RPC error:', JSON.stringify(error))
        throw error
      }
      links = data ?? []
      console.log(`[validate-links] Recheck: found ${links.length} links due`)
    } else if (mode === 'validate') {
      // Validate PENDING links (initial check)
      const { data, error } = await supabase
        .from('content_links')
        .select('*')
        .eq('status', 'PENDING')
        .order('last_checked_at', { ascending: true, nullsFirst: true })
        .limit(batchLimit)
      if (error) throw error
      links = data ?? []
      console.log(`[validate-links] Validate: found ${links.length} PENDING links`)
    } else {
      return new Response(
        JSON.stringify({ error: `Invalid mode: ${mode}. Use "validate", "recheck", or "single".`, success: false }),
        { status: 400, headers: { ...getCorsHeaders(req), 'Content-Type': 'application/json' } }
      )
    }

    if (!links.length) {
      return new Response(
        JSON.stringify({
          checked: 0, recovered: 0, still_broken: 0, auto_removed: 0, errors: 0,
          message: 'No links to process',
        }),
        { headers: { ...getCorsHeaders(req), 'Content-Type': 'application/json' } }
      )
    }

    let checked = 0
    let examined = 0
    let recovered = 0
    let stillBroken = 0
    let autoRemoved = 0
    let errorCount = 0
    const results: Array<{
      id: string; url: string; status: string;
      previous_status?: string; check_count?: number; error?: string;
    }> = []

    for (let i = 0; i < links.length; i++) {
      if (!budget.canStart(20_000)) break
      examined++
      const link = links[i]
      try {
        const previousStatus = link.status
        const previousCheckCount = link.check_count ?? 0
        console.log(`[validate-links] [${i + 1}/${links.length}] Checking: ${link.original_url} (status=${previousStatus}, check_count=${previousCheckCount})`)

        const result = await checkUrl(link.original_url)
        console.log(`[validate-links] Result: status=${result.status} http=${result.httpStatus} final=${result.finalUrl ?? 'none'}`)

        // Determine new check_count
        let newCheckCount = nextContentLinkCheckCount(
          previousStatus, link.http_status, previousCheckCount, result.status, result.httpStatus,
        )
        const wasBroken = ['BROKEN', 'TIMEOUT', 'BLOCKED'].includes(previousStatus)

        if (result.status === 'OK' || result.status === 'REDIRECT') {
          // Link recovered — reset check_count
          if (wasBroken && previousCheckCount > 0) {
            recovered++
            console.log(`[validate-links] RECOVERED: ${link.original_url} (was check_count=${previousCheckCount})`)
          }
        } else if (result.status === 'BROKEN' || result.status === 'TIMEOUT') {
          // Transient history cannot count toward confirmed-dead removal.
          console.log(`[validate-links] Still broken: ${link.original_url} check_count ${previousCheckCount} → ${newCheckCount}`)

          // Remove only after four confirmed-dead checks.
          if (
            mayRemoveContentLink(result.status, result.httpStatus, newCheckCount) &&
            !isRequiredContentLink(link.content_type, link.field_name)
          ) {
            console.log(`[validate-links] AUTO-REMOVING: ${link.original_url} after ${newCheckCount - 1} failed rechecks`)
            const { error: rpcErr } = await supabase.rpc('auto_remove_broken_link', { link_id: link.id })
            if (rpcErr) {
              console.error(`[validate-links] Auto-remove RPC failed:`, JSON.stringify(rpcErr))
              errorCount++
              results.push({
                id: link.id, url: link.original_url, status: 'ERROR',
                previous_status: previousStatus, check_count: newCheckCount,
                error: 'Auto-remove failed',
              })
            } else {
              autoRemoved++
              checked++
              results.push({
                id: link.id, url: link.original_url, status: 'AUTO_REMOVED',
                previous_status: previousStatus, check_count: newCheckCount,
              })
            }
            if (i < links.length - 1) await delay(BETWEEN_CHECK_DELAY)
            continue // Skip normal update — auto_remove_broken_link handles it
          }

          stillBroken++
        }

        // Transient failures stay eligible for monthly rechecks, never removal.
        newCheckCount = Math.min(newCheckCount, 3)

        // Update the content_links row
        const updatePayload: Record<string, unknown> = {
          status: result.status,
          http_status: result.httpStatus,
          last_checked_at: new Date().toISOString(),
          check_count: newCheckCount,
        }
        if (result.finalUrl) {
          updatePayload.final_url = result.finalUrl
          updatePayload.cleaned_url = result.finalUrl
        }

        const { error: updateErr } = await supabase
          .from('content_links')
          .update(updatePayload)
          .eq('id', link.id)

        if (updateErr) {
          console.error(`[validate-links] DB update failed for ${link.id}:`, JSON.stringify(updateErr))
          errorCount++
          results.push({
            id: link.id, url: link.original_url, status: 'ERROR',
            error: 'DB update failed',
          })
        } else {
          checked++
          results.push({
            id: link.id, url: link.original_url, status: result.status,
            previous_status: previousStatus, check_count: newCheckCount,
          })
        }

        // Rate limit delay
        if (i < links.length - 1) await delay(BETWEEN_CHECK_DELAY)
      } catch (e) {
        console.error(`[validate-links] Error processing ${link.original_url}:`, e)
        errorCount++
        results.push({ id: link.id, url: link.original_url, status: 'ERROR', error: 'Internal server error' })
      }
    }

    const response = { success: linkCheckRunSucceeded(checked, errorCount), items_examined: examined, items_changed: checked, items_failed: errorCount, deferred: Math.max(0, links.length - examined), checked, recovered, still_broken: stillBroken, auto_removed: autoRemoved, errors: errorCount, total: links.length, results }
    console.log(`[validate-links] Done: checked=${checked} recovered=${recovered} still_broken=${stillBroken} auto_removed=${autoRemoved} errors=${errorCount}`)
    return new Response(
      JSON.stringify(response),
      { headers: { ...getCorsHeaders(req), 'Content-Type': 'application/json' } }
    )
  } catch (e) {
    console.error('[validate-links] Fatal error:', e)
    return new Response(
      JSON.stringify({ error: 'Internal server error', success: false }),
      { status: 500, headers: { ...getCorsHeaders(req), 'Content-Type': 'application/json' } }
    )
  }
})

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}
