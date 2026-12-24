/**
 * venue-imagery — proposes a real photograph of a specific venue (2026-11-30).
 *
 * Two tiers. Website proposals are REVIEW-GATED: a human approves each in the
 * "Venue quality" inbox queue. Commons proposals are applied at once through
 * `auto_apply_media_review` (same apply path, reviewer_id NULL). Either way
 * `_apply_review_value`'s `venue_cover` arm puts the photo first in
 * `venues.images` and links the asset that carries its credit.
 *
 *   commons  Wikimedia files geotagged within 150 m of the venue whose own
 *            title or description names it. Free licence, credited.
 *   website  the `og:image` the venue publishes on its own site.
 *
 * Every rule about WHETHER a candidate may be shown lives in
 * `_shared/venue-image-guard.ts`. No category is ever eligible that would put
 * a cruising area, a toilet, or a venue hidden as high-risk on a photo.
 *
 * Misses are remembered in `venue_imagery_attempts`, not on `venues`: every
 * venues UPDATE fans out through the search reindex trigger. Without `offset`
 * the work list comes from `venue_imagery_candidates`, which skips venues tried
 * recently, so the scheduled run advances instead of re-reading one page.
 */

import {
  corsResponse,
  errorResponse,
  getServiceClient,
  jsonResponse,
  requireInternalOrAdmin,
} from '../_shared/supabase-client.ts'
import { WP_UA } from '../_shared/image-search.ts'
import { logoMirrorConfigured } from '../_shared/logo-mirror.ts'
import {
  fetchBytes,
  fetchWithTimeout,
  mirrorBytes,
  PERSON_MIN_SCORE,
  personScore,
  registerAsset,
  websitePool,
} from '../_shared/website-photo.ts'
import { depictsNamedPerson } from '../_shared/commons-depicts.ts'
import {
  VENUE_COMMONS_MAX_M,
  VENUE_IMAGE_EXCLUDED_CATEGORIES,
  isPlatformSite,
  venueImageVerdict,
  type VenueImageCandidate,
  type VenueImageVerdict,
  type VenueRow,
} from '../_shared/venue-image-guard.ts'

type Tier = 'commons' | 'website'
const TIERS: Tier[] = ['commons', 'website']

interface Venue extends VenueRow {
  id: string
  slug: string | null
}

interface RowResult {
  slug: string | null
  tier: Tier
  decision: 'queued' | 'applied' | 'refused' | 'skipped' | 'error'
  why: string
  url?: string
}

function stripHtml(value: string | undefined | null): string {
  let s = value ?? ''
  let prev: string
  do {
    prev = s
    s = s.replace(/<[^>]*>/g, '')
  } while (s !== prev)
  return s.replace(/[<>]/g, '').trim()
}

/** Commons files geotagged near the venue, as guard candidates. */
async function commonsPool(v: Venue): Promise<VenueImageCandidate[]> {
  const url =
    'https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=geosearch' +
    `&ggscoord=${v.latitude}|${v.longitude}&ggsradius=${VENUE_COMMONS_MAX_M}&ggsnamespace=6&ggslimit=50` +
    // colimit=max: the coordinates prop returns 10 by default, so every later
    // hit would read as having no geotag.
    '&prop=imageinfo|coordinates&colimit=max&iiprop=url|size|mime|extmetadata&iiurlwidth=1600'
  const res = await fetchWithTimeout(url, 15000, { headers: { 'User-Agent': WP_UA, Accept: 'application/json' } })
  if (!res?.ok) throw new Error(`commons ${res?.status ?? 'timeout'}`)
  const data = await res.json()
  const pages = Object.values(data?.query?.pages ?? {}) as Array<{
    pageid: number
    title: string
    coordinates?: Array<{ lat: number; lon: number }>
    imageinfo?: Array<{
      url?: string
      thumburl?: string
      width?: number
      height?: number
      mime?: string
      extmetadata?: Record<string, { value?: string }>
    }>
  }>
  const pool: VenueImageCandidate[] = []
  for (const p of pages) {
    const info = p.imageinfo?.[0]
    if (!info?.url || !/^image\/(jpeg|png)/.test(info.mime ?? '')) continue
    const meta = info.extmetadata ?? {}
    const coord = p.coordinates?.[0]
    pool.push({
      url: info.thumburl ?? info.url,
      source: 'wikimedia',
      sourceRef: p.title,
      text: stripHtml(meta.ImageDescription?.value),
      license: meta.LicenseShortName?.value ?? null,
      attribution: stripHtml(meta.Artist?.value) || null,
      width: info.width,
      height: info.height,
      latitude: coord?.lat ?? null,
      longitude: coord?.lon ?? null,
    })
  }
  return pool
}

/** Candidates the guard would send to review, in pool order, plus the first refusal. */
async function reviewable(
  v: Venue,
  pool: VenueImageCandidate[],
): Promise<{ ok: Array<{ c: VenueImageCandidate; verdict: VenueImageVerdict }>; firstRefusal: { c: VenueImageCandidate; verdict: VenueImageVerdict } | null }> {
  const ok: Array<{ c: VenueImageCandidate; verdict: VenueImageVerdict }> = []
  let firstRefusal: { c: VenueImageCandidate; verdict: VenueImageVerdict } | null = null
  for (const c of pool) {
    if (ok.length >= MAX_PIXEL_CHECKS) break
    let verdict = venueImageVerdict(v, c)
    if (verdict.decision === 'review' && c.source === 'wikimedia') {
      if ((await depictsNamedPerson(c.sourceRef)) === true) {
        c.depictsNamedPerson = true
        verdict = venueImageVerdict(v, c)
      }
    }
    if (verdict.decision === 'review') ok.push({ c, verdict })
    else firstRefusal ??= { c, verdict }
  }
  return { ok, firstRefusal }
}

/** Most reviewable candidates per venue whose pixels are checked. */
const MAX_PIXEL_CHECKS = 4

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return corsResponse(req)

  const supabase = getServiceClient()
  const gate = await requireInternalOrAdmin(req, supabase)
  if (gate instanceof Response) return gate

  const body = await req.json().catch(() => ({}))
  const tier: Tier = TIERS.includes(body.tier) ? body.tier : 'commons'
  const batchSize = Math.min(Math.max(Number(body.batch_size ?? 20), 1), 50)
  const offset = typeof body.offset === 'number' ? Math.max(body.offset, 0) : null
  const dryRun = body.dry_run === true
  const onlySlug: string | null = typeof body.slug === 'string' ? body.slug : null

  if (!dryRun && !logoMirrorConfigured()) {
    return errorResponse('IMAGE_CDN_BASE_URL / IMAGE_CDN_ADMIN_SECRET is not configured; pass dry_run:true.', 500, req)
  }

  let q = supabase
    .from('venues')
    .select('id, slug, name, category, website, safety_gated, latitude, longitude')
    .is('duplicate_of_id', null)
    .is('closed_at', null)
    .eq('seo_indexable', true)
    .eq('safety_gated', false)
    .not('category', 'in', `(${[...VENUE_IMAGE_EXCLUDED_CATEGORIES].join(',')})`)
    .or('images.is.null,images.eq.{}')
    .order('quality_score', { ascending: false, nullsFirst: false })
    .order('id', { ascending: true })
  if (offset !== null || onlySlug) q = q.range(offset ?? 0, (offset ?? 0) + batchSize - 1)
  else {
    const list = await supabase.rpc('venue_imagery_candidates', { p_tier: tier, p_limit: batchSize })
    if (list.error) return errorResponse(list.error.message, 500, req)
    const ids = (list.data ?? []) as string[]
    if (!ids.length) return jsonResponse({ tier, dry_run: dryRun, considered: 0, queued: 0, refused: 0, errors: 0, results: [] }, 200, req)
    q = q.in('id', ids)
  }
  if (tier === 'commons') q = q.not('latitude', 'is', null).not('longitude', 'is', null)
  // NULL url_status means unchecked, not broken; a bare neq() would drop it.
  if (tier === 'website') q = q.not('website', 'is', null).or('url_status.is.null,url_status.neq.broken')
  if (onlySlug) q = q.eq('slug', onlySlug)

  const { data: rows, error: rowsErr } = await q
  if (rowsErr) return errorResponse(rowsErr.message, 500, req)
  const venues = (rows ?? []) as Venue[]

  // A venue with an open photo proposal is waiting for a human.
  const open = new Set<string>()
  if (venues.length > 0) {
    const { data, error } = await supabase
      .from('entity_review_queue')
      .select('entity_id')
      .eq('entity_type', 'venue')
      .eq('field', 'cover_photo')
      .eq('status', 'open')
      .in('entity_id', venues.map((v) => v.id))
    if (error) return errorResponse(error.message, 500, req)
    for (const r of data ?? []) open.add((r as { entity_id: string }).entity_id)
  }

  const results: RowResult[] = []
  let queued = 0
  let refused = 0
  let errors = 0

  for (const v of venues) {
    if (open.has(v.id)) {
      results.push({ slug: v.slug, tier, decision: 'skipped', why: 'open_proposal' })
      continue
    }
    try {
      let pool: VenueImageCandidate[]
      let siteBytes = new Map<string, { bytes: Uint8Array; type: string }>()
      if (tier === 'commons') {
        pool = await commonsPool(v)
      } else {
        // A platform listing is never the venue's own site; don't fetch it.
        if (isPlatformSite(v.website!)) {
          results.push({ slug: v.slug, tier, decision: 'refused', why: 'platform_site' })
          refused++
          continue
        }
        const w = await websitePool(v.website!)
        pool = w.pool
        siteBytes = w.bytes
      }
      if (pool.length === 0) {
        results.push({ slug: v.slug, tier, decision: 'refused', why: 'no_hits' })
        refused++
        continue
      }
      const { ok, firstRefusal } = await reviewable(v, pool)
      if (ok.length === 0) {
        results.push({ slug: v.slug, tier, decision: 'refused', why: firstRefusal?.verdict.why ?? 'no_hits', url: firstRefusal?.c.url })
        refused++
        continue
      }

      // Look at the pixels before anyone is asked to: no people, ever. Try the
      // next reviewable candidate when one shows people.
      let chosen: { c: VenueImageCandidate; verdict: VenueImageVerdict; img: { bytes: Uint8Array; type: string } } | null = null
      let lastWhy = ''
      let unavailable = false
      for (const cand of ok) {
        const img = siteBytes.get(cand.c.url) ?? await fetchBytes(cand.c.url)
        if (!img) {
          lastWhy = 'image_fetch_failed'
          continue
        }
        const persons = await personScore(img.bytes)
        if (persons === null) {
          unavailable = true
          break
        }
        if (persons >= PERSON_MIN_SCORE) {
          lastWhy = `people_detected:${persons.toFixed(2)}`
          continue
        }
        chosen = { ...cand, img }
        break
      }
      if (unavailable) {
        results.push({ slug: v.slug, tier, decision: 'error', why: 'people_check_unavailable' })
        errors++
        continue
      }
      if (!chosen) {
        results.push({ slug: v.slug, tier, decision: 'refused', why: lastWhy || 'no_hits', url: ok[0].c.url })
        refused++
        continue
      }
      const { c, verdict, img } = chosen

      if (dryRun) {
        results.push({ slug: v.slug, tier, decision: 'queued', why: `dry_run:${verdict.why}`, url: c.url })
        queued++
        continue
      }

      const mirrored = await mirrorBytes(img.bytes, img.type, 'venue-images')
      if (!mirrored) {
        results.push({ slug: v.slug, tier, decision: 'error', why: 'mirror_failed', url: c.url })
        errors++
        continue
      }
      const alt = (c.text || `${v.name}.`).slice(0, 300)
      const assetId = await registerAsset(supabase, c, mirrored, alt)
      if (!assetId) {
        results.push({ slug: v.slug, tier, decision: 'error', why: 'asset_register_failed', url: mirrored.url })
        errors++
        continue
      }

      const { data: qRow, error: qErr } = await supabase.from('entity_review_queue').insert({
        entity_type: 'venue',
        entity_id: v.id,
        field: 'cover_photo',
        proposed_value: {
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
        confidence: tier === 'commons' ? 0.9 : 0.6,
        model: `venue-imagery:${tier}`,
        status: 'open',
      }).select('id').single()
      if (qErr) {
        const dup = qErr.message.includes('duplicate key')
        results.push({ slug: v.slug, tier, decision: dup ? 'skipped' : 'error', why: dup ? 'already_queued' : qErr.message.slice(0, 160) })
        if (!dup) errors++
        continue
      }
      // A Commons file is licensed, near the venue, names it, and shows no
      // people: it is applied without waiting for a reviewer.
      if (tier === 'commons' && qRow?.id) {
        const { data: applied, error: aErr } = await supabase.rpc('auto_apply_media_review', { p_id: qRow.id })
        if (!aErr && applied?.applied) {
          results.push({ slug: v.slug, tier, decision: 'applied', why: verdict.why, url: mirrored.url })
          queued++
          continue
        }
        if (aErr) console.warn('[venue-imagery] auto apply failed', v.slug, aErr.message)
      }
      results.push({ slug: v.slug, tier, decision: 'queued', why: verdict.why, url: mirrored.url })
      queued++
    } catch (err) {
      results.push({ slug: v.slug, tier, decision: 'error', why: String(err).slice(0, 160) })
      errors++
    }
  }

  if (!dryRun) {
    const attempted = venues.map((v, i) => ({ venue_id: v.id, tier, decision: results[i]?.decision ?? 'error', why: results[i]?.why?.slice(0, 200) ?? null, attempted_at: new Date().toISOString() }))
      .filter(a => a.why !== 'open_proposal')
    if (attempted.length) {
      const saved = await supabase.from('venue_imagery_attempts').upsert(attempted, { onConflict: 'venue_id,tier' })
      if (saved.error) console.warn('[venue-imagery] attempt memory', saved.error.message)
    }
  }

  return jsonResponse({ tier, dry_run: dryRun, offset, considered: venues.length, queued, refused, errors, results }, 200, req)
})
