// personality-link-checker — liveness for a public personality's own website.
// Probes personalities.website_url (HEAD→GET, redirect-manual). Only 404/410
// mark it dead; bot walls (401/403/405/429) and timeouts never do (see
// _shared/link-health.ts). Never deletes: a dead website is hidden on the
// page (PersonalityDetail.parts.tsx) and dropped from the crawler sameAs.
// Own cursor website_checked_at, never-checked first.
//
// Auth: internal secret (job runtime) or admin/service-role.
// Body: { batch_limit?, dry_run?, personality_ids? }.

import { getCorsHeaders, getServiceClient, requireInternalOrAdmin, jsonResponse } from '../_shared/supabase-client.ts'
import { probeLink } from '../_shared/link-health.ts'
import { boundedBatch, workBudget } from '../_shared/work-budget.ts'

const DEFAULT_BATCH = 50

function toStatus(s: string): string {
  if (s === 'ok' || s === 'redirect') return 'live'
  if (s === 'broken') return 'dead_link'
  if (s === 'blocked') return 'blocked'
  return 'unknown'
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: getCorsHeaders(req) })

  const supabase = getServiceClient()
  const auth = await requireInternalOrAdmin(req, supabase)
  if (auth instanceof Response) return auth

  const body = await req.json().catch(() => ({}))
  const batchLimit = boundedBatch(body.batch_limit, DEFAULT_BATCH, 50)
  const budget = workBudget(75_000)
  const dryRun: boolean = body.dry_run ?? false
  const ids: string[] | undefined = body.personality_ids

  let q = supabase
    .from('personalities')
    .select('id, website_url')
    .eq('visibility', 'public')
    .is('duplicate_of_id', null)
    .not('website_url', 'is', null)
  if (ids?.length) q = q.in('id', ids.slice(0, batchLimit))
  else q = q.order('website_checked_at', { ascending: true, nullsFirst: true }).limit(batchLimit)
  const { data: rows, error } = await q
  if (error) return jsonResponse({ error: error.message, success: false }, 500, req)
  if (!rows?.length) return jsonResponse({ success: true, checked: 0, message: 'none' }, 200, req)

  const counts: Record<string, number> = {}
  const dead: Array<{ id: string; url: string }> = []
  let checked = 0, failed = 0

  for (const p of rows) {
    if (!budget.canStart(20_000)) break
    checked++
    let status: string
    try {
      status = toStatus(await probeLink(p.website_url as string, { timeoutMs: 8000 }))
    } catch {
      status = 'unknown'
    }
    counts[status] = (counts[status] ?? 0) + 1
    if (status === 'dead_link') dead.push({ id: p.id as string, url: p.website_url as string })
    if (!dryRun) {
      const { error: updateError } = await supabase.from('personalities')
        .update({ website_status: status, website_checked_at: new Date().toISOString() })
        .eq('id', p.id)
      if (updateError) failed++
    }
  }

  return jsonResponse({
    success: failed === 0, checked, items_examined: checked, items_changed: dryRun ? 0 : checked - failed,
    items_failed: failed, deferred: rows.length - checked, counts, dead_links: dead.slice(0, 20), dry_run: dryRun,
  }, 200, req)
})
