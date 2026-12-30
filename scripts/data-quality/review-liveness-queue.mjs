#!/usr/bin/env node

/** Recheck every open Existence Engine flag against its current URL. */

const APPLY = process.argv.includes('--apply')
const reviewerArg = process.argv.find((arg) => arg.startsWith('--reviewer='))
const REVIEWER_ID = reviewerArg?.slice('--reviewer='.length)
const SERVICE_KEY = process.env.SERVICE_KEY
const REST = 'https://xqeacpakadqfxjxjcewc.supabase.co/rest/v1'
if (!SERVICE_KEY) throw new Error('SERVICE_KEY is required')
if (APPLY && !REVIEWER_ID) throw new Error('--reviewer=<uuid> is required with --apply')

const apiHeaders = { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' }

async function rest(path, { method = 'GET', body, prefer = 'return=representation' } = {}) {
  const response = await fetch(`${REST}${path}`, {
    method,
    headers: { ...apiHeaders, Prefer: prefer },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()
  if (!response.ok) throw new Error(`${method} ${path}: ${text}`)
  return text ? JSON.parse(text) : null
}

async function fetchAll(path) {
  const rows = []
  for (let offset = 0; ; offset += 1000) {
    const page = await rest(`${path}&limit=1000&offset=${offset}`)
    rows.push(...page)
    if (page.length < 1000) return rows
  }
}

function chunks(values, size) {
  const result = []
  for (let i = 0; i < values.length; i += size) result.push(values.slice(i, i + size))
  return result
}

async function mapLimit(values, limit, fn) {
  const result = new Array(values.length)
  let cursor = 0
  async function worker() {
    while (cursor < values.length) {
      const index = cursor++
      result[index] = await fn(values[index], index)
    }
  }
  await Promise.all(Array.from({ length: limit }, worker))
  return result
}

function parked(url) {
  return /(?:hugedomains\.com|sedoparking\.com|afternic\.com|dan\.com\/buy-domain|godaddy\.com\/forsale)/i.test(url)
}

async function checkUrl(url) {
  if (!url) return { outcome: 'ambiguous', status: null, error: 'missing_url', finalUrl: null }
  try {
    const response = await fetch(url, {
      redirect: 'follow',
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; QueerGuideQualityReview/1.0)' },
      signal: AbortSignal.timeout(15_000),
    })
    const status = response.status
    const finalUrl = response.url
    await response.body?.cancel()
    if (parked(finalUrl)) return { outcome: 'dead', status, error: 'parked_domain', finalUrl }
    if (status === 404 || status === 410) return { outcome: 'dead', status, error: null, finalUrl }
    if (status >= 200 && status < 400) return { outcome: 'alive', status, error: null, finalUrl }
    return { outcome: 'ambiguous', status, error: `http_${status}`, finalUrl }
  } catch (error) {
    const code = error?.cause?.code ?? error?.name ?? 'fetch_error'
    if (['ENOTFOUND', 'EAI_AGAIN'].includes(code)) return { outcome: 'dead', status: null, error: code, finalUrl: null }
    return { outcome: 'ambiguous', status: null, error: code, finalUrl: null }
  }
}

const audits = await fetchAll('/entity_existence_audit?action=eq.flag&reverted_at=is.null&select=id,entity_type,entity_id,reason,signals,created_at&order=id.asc')
const entities = new Map()
for (const entityType of ['venue', 'marketplace']) {
  const ids = audits.filter((row) => row.entity_type === entityType).map((row) => row.entity_id)
  const table = entityType === 'venue' ? 'venues' : 'marketplace_listings'
  const select = entityType === 'venue'
    ? 'id,name,website,closed_at,needs_attention'
    : 'id,title,external_url,affiliate_url,status,deprecated_at'
  for (const batch of chunks(ids, 65)) {
    const rows = await fetchAll(`/${table}?id=in.(${batch.join(',')})&select=${select}`)
    for (const row of rows) entities.set(`${entityType}:${row.id}`, row)
  }
}

const checks = await mapLimit(audits, 24, async (audit) => {
  const entity = entities.get(`${audit.entity_type}:${audit.entity_id}`)
  if (!entity) throw new Error(`Missing ${audit.entity_type} ${audit.entity_id}`)
  const url = audit.entity_type === 'venue' ? entity.website : (entity.external_url ?? entity.affiliate_url)
  const check = await checkUrl(url)
  let decision
  if (audit.entity_type === 'marketplace') decision = check.outcome === 'dead' ? 'archive' : check.outcome === 'alive' ? 'keep_live' : 'insufficient'
  else decision = check.outcome === 'alive' ? 'keep_live' : 'insufficient'
  return { audit, entity, url, check, decision }
})

const summary = {}
const domainSummary = {}
for (const row of checks) {
  const key = `${row.audit.entity_type}:${row.decision}:${row.check.status ?? row.check.error}`
  summary[key] = (summary[key] ?? 0) + 1
  let domain = 'invalid'
  try { domain = new URL(row.url).hostname } catch {}
  const dkey = `${row.audit.entity_type}:${domain}:${row.decision}`
  domainSummary[dkey] = (domainSummary[dkey] ?? 0) + 1
}
console.log(JSON.stringify({
  mode: APPLY ? 'apply' : 'audit',
  checked: checks.length,
  summary,
  topDomains: Object.entries(domainSummary).sort((a, b) => b[1] - a[1]).slice(0, 30),
  samples: checks.slice(0, 20).map(({ audit, entity, url, check, decision }) => ({ auditId: audit.id, type: audit.entity_type, label: entity.name ?? entity.title, url, check, decision })),
}, null, 2))

if (APPLY) {
  const now = new Date().toISOString()
  const signalRows = checks.map(({ audit, url, check, decision }) => ({
    entity_type: audit.entity_type,
    entity_id: audit.entity_id,
    signal_kind: 'http_status',
    verdict: decision === 'keep_live' ? 'alive' : decision === 'archive' ? 'dead' : 'ambiguous',
    weight: decision === 'archive' ? 1 : decision === 'keep_live' ? 1 : 0.5,
    source: 'human-review-recheck',
    details: { url, status: check.status, final_url: check.finalUrl, error: check.error, review_decision: decision, audit_id: audit.id },
    observed_at: now,
  }))
  for (const batch of chunks(signalRows, 100)) await rest('/entity_existence_signals', { method: 'POST', body: batch, prefer: 'return=minimal' })

  const archives = checks.filter((row) => row.decision === 'archive')
  for (const batch of chunks(archives, 60)) {
    const ids = batch.map((row) => row.audit.entity_id)
    await rest(`/marketplace_listings?id=in.(${ids.join(',')})&status=in.(active,sold_out)`, { method: 'PATCH', body: { status: 'inactive' } })
  }
  const archiveAudits = archives.map(({ audit, entity, url, check }) => ({
    entity_type: 'marketplace',
    entity_id: audit.entity_id,
    action: 'archive',
    reason: 'human_review_current_product_url_dead',
    signals: { review_check: { url, status: check.status, final_url: check.finalUrl, error: check.error } },
    prev_state: { status: entity.status, deprecated_at: entity.deprecated_at },
    created_by: REVIEWER_ID,
    created_at: now,
  }))
  for (const batch of chunks(archiveAudits, 100)) await rest('/entity_existence_audit', { method: 'POST', body: batch, prefer: 'return=minimal' })

  const venueIds = checks.filter((row) => row.audit.entity_type === 'venue').map((row) => row.audit.entity_id)
  for (const batch of chunks(venueIds, 65)) await rest(`/venues?id=in.(${batch.join(',')})`, { method: 'PATCH', body: { needs_attention: false } })

  const groups = new Map()
  for (const row of checks) {
    const reason = row.decision === 'archive'
      ? `human_review_archived_current_url_${row.check.status ?? row.check.error}`
      : row.decision === 'keep_live'
        ? `human_review_kept_live_current_url_${row.check.status}`
        : row.audit.entity_type === 'venue'
          ? 'human_review_insufficient_broken_website_is_not_closure_evidence'
          : `human_review_insufficient_url_result_${row.check.status ?? row.check.error}`
    if (!groups.has(reason)) groups.set(reason, [])
    groups.get(reason).push(row.audit.id)
  }
  for (const [reason, ids] of groups) {
    for (const batch of chunks(ids, 80)) {
      await rest(`/entity_existence_audit?id=in.(${batch.join(',')})&action=eq.flag&reverted_at=is.null`, {
        method: 'PATCH', body: { reverted_at: now, reverted_by: REVIEWER_ID, reason },
      })
    }
  }
  console.log(JSON.stringify({ applied: checks.length, archived: archives.length, keptLive: checks.filter((x) => x.decision === 'keep_live').length, insufficient: checks.filter((x) => x.decision === 'insufficient').length, reviewedAt: now }, null, 2))
}
