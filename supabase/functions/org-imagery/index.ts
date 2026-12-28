/**
 * org-imagery — proposes an organization's cover photo from the og:image its
 * own website publishes (2026-12-22). Sibling of venue-imagery's website tier,
 * which humans approved 198 of 201 times.
 *
 * REVIEW-GATED. Proposals land in entity_review_queue (entity_type
 * 'organization', field 'cover_photo'); `_apply_review_value`'s `org_cover`
 * arm writes cover_image_url on approval and links the asset.
 *
 * The same guard as venues (`venue-image-guard.ts`: own site, page names the
 * organization, landscape, not a logo or stock photo) plus the pixel check:
 * no people at all. Venue-identity orgs are excluded by the work list, because
 * their imagery lives on the venue.
 *
 * Misses are remembered in `org_imagery_attempts`; the work list comes from
 * `org_imagery_candidates`. Pass `slug` to try one organization.
 */

import {
  corsResponse,
  errorResponse,
  getServiceClient,
  jsonResponse,
  requireInternalOrAdmin,
} from '../_shared/supabase-client.ts'
import { logoMirrorConfigured } from '../_shared/logo-mirror.ts'
import { isPlatformSite, venueImageVerdict, type VenueImageCandidate, type VenueRow } from '../_shared/venue-image-guard.ts'
import { mirrorBytes, PERSON_MIN_SCORE, personScore, registerAsset, websitePool } from '../_shared/website-photo.ts'

interface Org {
  id: string
  slug: string | null
  name: string
  website: string
  safety_gated: boolean | null
}

interface RowResult {
  id: string
  slug: string | null
  decision: 'queued' | 'refused' | 'skipped' | 'error'
  why: string
  url?: string
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return corsResponse(req)

  const supabase = getServiceClient()
  const gate = await requireInternalOrAdmin(req, supabase)
  if (gate instanceof Response) return gate

  const body = await req.json().catch(() => ({}))
  const batchSize = Math.min(Math.max(Number(body.batch_size ?? 15), 1), 50)
  const dryRun = body.dry_run === true
  const onlySlug: string | null = typeof body.slug === 'string' ? body.slug : null

  if (!dryRun && !logoMirrorConfigured()) {
    return errorResponse('IMAGE_CDN_BASE_URL / IMAGE_CDN_ADMIN_SECRET is not configured; pass dry_run:true.', 500, req)
  }

  let ids: string[]
  if (onlySlug) {
    const { data, error } = await supabase.from('organizations').select('id').eq('slug', onlySlug).limit(1)
    if (error) return errorResponse(error.message, 500, req)
    ids = (data ?? []).map((r: { id: string }) => r.id)
  } else {
    const list = await supabase.rpc('org_imagery_candidates', { p_limit: batchSize })
    if (list.error) return errorResponse(list.error.message, 500, req)
    ids = (list.data ?? []) as string[]
  }
  if (!ids.length) return jsonResponse({ dry_run: dryRun, considered: 0, queued: 0, refused: 0, errors: 0, results: [] }, 200, req)

  // Re-read with the same eligibility filters, so a slug call cannot bypass them.
  const { data: rows, error: rowsErr } = await supabase
    .from('organizations')
    .select('id, slug, name, website, safety_gated, roles, primary_venue_id, cover_image_url')
    .in('id', ids)
    .is('duplicate_of_id', null)
    .eq('status', 'active')
    .eq('safety_gated', false)
    .not('website', 'is', null)
  if (rowsErr) return errorResponse(rowsErr.message, 500, req)
  const orgs = ((rows ?? []) as Array<Org & { roles: string[] | null; primary_venue_id: string | null; cover_image_url: string | null }>)
    .filter((o) => !(o.primary_venue_id && (o.roles ?? []).length === 1 && o.roles![0] === 'venue'))
    .filter((o) => !o.cover_image_url?.trim())

  const open = new Set<string>()
  if (orgs.length > 0) {
    const { data, error } = await supabase
      .from('entity_review_queue')
      .select('entity_id')
      .eq('entity_type', 'organization')
      .eq('field', 'cover_photo')
      .eq('status', 'open')
      .in('entity_id', orgs.map((o) => o.id))
    if (error) return errorResponse(error.message, 500, req)
    for (const r of data ?? []) open.add((r as { entity_id: string }).entity_id)
  }

  const results: RowResult[] = []
  let queued = 0
  let refused = 0
  let errors = 0
  const refuse = (o: Org, why: string, url?: string) => {
    results.push({ id: o.id, slug: o.slug, decision: 'refused', why, url })
    refused++
  }
  const fail = (o: Org, why: string, url?: string) => {
    results.push({ id: o.id, slug: o.slug, decision: 'error', why, url })
    errors++
  }

  for (const o of orgs) {
    if (open.has(o.id)) {
      results.push({ id: o.id, slug: o.slug, decision: 'skipped', why: 'open_proposal' })
      continue
    }
    try {
      if (isPlatformSite(o.website)) {
        refuse(o, 'platform_site')
        continue
      }
      const w = await websitePool(o.website, "Photo from the organisation's website")
      if (!w.pool.length) {
        refuse(o, 'no_hits')
        continue
      }
      const asVenue: VenueRow = { name: o.name, category: null, website: o.website, safety_gated: o.safety_gated, latitude: null, longitude: null }
      // The og:image first, then the page's own photos: the first that passes
      // the guard and shows no people.
      let chosen: { c: VenueImageCandidate; verdict: { why: string }; img: { bytes: Uint8Array; type: string } } | null = null
      let lastWhy = ''
      let lastUrl: string | undefined
      let unavailable = false
      for (const c of w.pool) {
        const verdict = venueImageVerdict(asVenue, c)
        if (verdict.decision !== 'review') { lastWhy ||= verdict.why; lastUrl ??= c.url; continue }
        const img = w.bytes.get(c.url)!
        const persons = await personScore(img.bytes)
        if (persons === null) { unavailable = true; lastUrl = c.url; break }
        if (persons >= PERSON_MIN_SCORE) { lastWhy = `people_detected:${persons.toFixed(2)}`; lastUrl = c.url; continue }
        chosen = { c, verdict, img }
        break
      }
      if (unavailable) {
        fail(o, 'people_check_unavailable', lastUrl)
        continue
      }
      if (!chosen) {
        refuse(o, lastWhy || 'no_hits', lastUrl)
        continue
      }
      const { c, verdict } = chosen
      // Website provenance is not permission to republish. The website tier
      // does not verify a rights grant, even when the image passes visual and
      // identity checks. Do not copy bytes to the public CDN or create a
      // proposal until a source-aware licence workflow supplies evidence.
      if (c.source === 'venue_website') {
        refuse(o, 'reuse_permission_unverified', c.url)
        continue
      }
      if (dryRun) {
        results.push({ id: o.id, slug: o.slug, decision: 'queued', why: `dry_run:${verdict.why}`, url: c.url })
        queued++
        continue
      }

      const mirrored = await mirrorBytes(chosen.img.bytes, chosen.img.type, 'org-images')
      if (!mirrored) {
        fail(o, 'mirror_failed', c.url)
        continue
      }
      const alt = (c.text || `${o.name}.`).slice(0, 300)
      const assetId = await registerAsset(supabase, c, mirrored, alt)
      if (!assetId) {
        fail(o, 'asset_register_failed', mirrored.url)
        continue
      }
      const { error: qErr } = await supabase.from('entity_review_queue').insert({
        entity_type: 'organization',
        entity_id: o.id,
        field: 'cover_photo',
        proposed_value: {
          // `name` titles the row in the Review workspace's quality-other queue.
          name: `${o.name} — cover photo`,
          url: mirrored.url,
          alt,
          source: c.source,
          license: c.license,
          attribution: c.attribution,
          asset_id: assetId,
          upstream: c.url,
          source_ref: c.sourceRef,
          why: verdict.why,
        },
        confidence: 0.6,
        model: 'org-imagery:website',
        status: 'open',
      })
      if (qErr) {
        const dup = qErr.message.includes('duplicate key')
        if (dup) results.push({ id: o.id, slug: o.slug, decision: 'skipped', why: 'already_queued' })
        else fail(o, qErr.message.slice(0, 160))
        continue
      }
      results.push({ id: o.id, slug: o.slug, decision: 'queued', why: verdict.why, url: mirrored.url })
      queued++
    } catch (err) {
      fail(o, String(err).slice(0, 160))
    }
  }

  if (!dryRun) {
    const attempted = results
      .filter((r) => r.why !== 'open_proposal')
      .map((r) => ({ organization_id: r.id, decision: r.decision, why: r.why.slice(0, 200), attempted_at: new Date().toISOString() }))
    if (attempted.length) {
      const saved = await supabase.from('org_imagery_attempts').upsert(attempted, { onConflict: 'organization_id' })
      if (saved.error) console.warn('[org-imagery] attempt memory', saved.error.message)
    }
  }

  return jsonResponse({ dry_run: dryRun, considered: orgs.length, queued, refused, errors, results }, 200, req)
})
