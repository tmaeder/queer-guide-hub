/**
 * tag-imagery — acquires photographs for glossary entries.
 *
 * Glossary photography was retired on 2026-08-28 and re-introduced on
 * 2026-10-10 under a write-time contract (99991791616269). This is the producer
 * for that contract, and it is deliberately NOT a re-run of what was retired.
 * The retirement's own header describes the old mechanism: "taking the TOP-1
 * Pexels/Unsplash hit for a keyword-mapped tag name -- no scoring, no
 * content-match check -- and 1,262 of them with no recoverable license".
 *
 * THREE TIERS, AND NONE OF THEM PUBLISHES UNATTENDED. Tier 1 did until
 * 2026-10-11; the first 40-row dry run on prod returned 12 auto-publish
 * candidates and ZERO of the 12 were right, so the guard's verdict union lost
 * its `publish` arm and this function has no apply branch left. The numbers and
 * the mechanism are in `_shared/tag-image-guard.ts`'s P18 branch.
 *
 *   1. `wikidata:p18` -- the image a Wikidata editor curated on the tag's OWN
 *      entity. Review-gated like the rest: the entity is right for the ENTITY,
 *      and this corpus's tags systematically do not mean their namesake entity.
 *      QIDs listed in
 *      `tag_wikidata_repair_audit` are skipped: that table is the register of
 *      identifiers this repo has already disowned for pointing at the wrong
 *      thing, and it is exactly what would otherwise reproduce `cum` ->
 *      Sca_fell_massif.
 *   2. `wikimedia` -- Commons keyword search, corroborated against the tag's
 *      name and approved aliases, then REVIEW-GATED. Corroboration bounds the
 *      candidate set and cannot settle a namesake (`unicorn` really does appear
 *      in "Unicorn_spider_outline.jpg"), so a human decides.
 *   3. `pexels` / `unsplash` -- stock, REVIEW-GATED, and refused outright on any
 *      `is_adult` or `is_sensitive` tag. Both licences bar implying an
 *      identifiable model's association with sensitive subject matter, and 70%
 *      of the indexable glossary is adult.
 *
 * Every verdict comes from `_shared/tag-image-guard.ts`, which is pure and
 * unit-tested against the real strings the retired corpus published.
 *
 * THE REPORT CARRIES PER-ROW `results`, NOT ONLY TALLIES. `class_refused: 6`
 * reads the same whether the six were right or half wrong -- the lesson from
 * `city_qid_gap_link`, where aggregate counters hid three false refusals that
 * would have written most of China off permanently. It also states the tier it
 * worked, because an engine that silently works a different list than the one
 * it was asked for is the defect that hid for months in `cities_due_for_refresh`.
 */
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.50.5'
import {
  corsResponse,
  errorResponse,
  getServiceClient,
  jsonResponse,
  requireInternalOrAdmin,
} from '../_shared/supabase-client.ts'
import {
  fetchFromPexels,
  fetchFromUnsplash,
  fetchFromWikimedia,
  WP_UA,
} from '../_shared/image-search.ts'
import { canonicaliseUrl, sha256Hex } from '../_shared/image-assets.ts'
import { depictsNamedPerson } from '../_shared/commons-depicts.ts'
import { logoMirrorConfigured, mirrorImageToR2 } from '../_shared/logo-mirror.ts'
import {
  tagImageVerdict,
  type TagImageCandidate,
  type TagImageSource,
  type TagImageVerdict,
} from '../_shared/tag-image-guard.ts'

type Tier = 'p18' | 'commons' | 'stock' | 'curated'
const TIERS: Tier[] = ['p18', 'commons', 'stock']

const MAX_BYTES = 6_000_000
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

interface TagRow {
  id: string
  slug: string
  name: string
  category: string | null
  is_adult: boolean | null
  is_sensitive: boolean | null
  wikidata_id: string | null
  enrichment_status: Record<string, unknown> | null
}

interface RowResult {
  slug: string
  tier: Tier | null
  decision: 'queued' | 'refused' | 'skipped' | 'error'
  why: string
  url?: string
}

/**
 * Commons Artist / ImageDescription values are HTML. Strip tags to a FIXPOINT:
 * one pass is bypassable, because removing the inner tag of `<scr<script>ipt>`
 * splices the outer one back into a live tag (CodeQL
 * js/incomplete-multi-character-sanitization). Then drop stray angle brackets.
 *
 * Byte-identical to `queer-imagery-backfill`'s stripHtml, which already carried
 * this fix — same input (Commons `extmetadata` HTML), so same shape rather than
 * a second one.
 */
function stripHtml(value: string | undefined | null): string {
  let s = value ?? ''
  let prev: string
  do {
    prev = s
    s = s.replace(/<[^>]*>/g, '')
  } while (s !== prev)
  return s.replace(/[<>]/g, '').trim()
}

/** One Commons imageinfo call: canonical URL, dimensions, artist, licence. */
async function commonsFileInfo(fileTitle: string): Promise<{
  url: string
  width: number
  height: number
  attribution: string | null
  license: string | null
  description: string
} | null> {
  const res = await fetch(
    `https://commons.wikimedia.org/w/api.php?action=query&titles=${encodeURIComponent(fileTitle)}` +
      `&prop=imageinfo&iiprop=url|size|extmetadata&iiurlwidth=1600&format=json`,
    { headers: { 'User-Agent': WP_UA, Accept: 'application/json' } },
  )
  if (!res.ok) return null
  const data = await res.json()
  const page = Object.values(data?.query?.pages ?? {})[0] as {
    imageinfo?: Array<{
      url?: string
      thumburl?: string
      width?: number
      height?: number
      extmetadata?: Record<string, { value?: string }>
    }>
  }
  const info = page?.imageinfo?.[0]
  if (!info?.url) return null
  const meta = info.extmetadata ?? {}
  return {
    // The thumb is a 1600px render of the original; the original can be a
    // 40 MB TIFF-sized JPEG that blows MAX_BYTES for no visual gain.
    url: info.thumburl ?? info.url,
    width: info.width ?? 0,
    height: info.height ?? 0,
    attribution: stripHtml(meta.Artist?.value) || null,
    license: meta.LicenseShortName?.value ?? null,
    description: stripHtml(meta.ImageDescription?.value),
  }
}

/**
 * The tag's own Wikidata entity -> P18.
 *
 * `wbgetclaims` rather than a SPARQL query: one request, no breaker, and it
 * returns the claim for exactly the entity asked for. A null means the entity
 * carries no image, which is a NEGATIVE FINDING about the entity and not an
 * error -- the two must stay distinguishable or an outage gets recorded as
 * "this tag has no picture" and the tag is written off.
 */
async function p18File(qid: string): Promise<string | null> {
  const res = await fetch(
    `https://www.wikidata.org/w/api.php?action=wbgetclaims&entity=${encodeURIComponent(qid)}` +
      `&property=P18&format=json`,
    { headers: { 'User-Agent': WP_UA, Accept: 'application/json' } },
  )
  if (!res.ok) throw new Error(`wikidata ${res.status}`)
  const data = await res.json()
  const file = data?.claims?.P18?.[0]?.mainsnak?.datavalue?.value
  return typeof file === 'string' && file.length > 0 ? `File:${file}` : null
}

const STOCK_PER_SOURCE = 4

/**
 * First candidate in the pool the guard sends to review; otherwise the first
 * candidate with its refusal, so the reported reason is the top hit's.
 * The person lookup runs only on a candidate that already passed everything
 * else, so it costs two requests per QUEUED tag, not per hit.
 */
async function pickCandidate(
  tag: TagRow,
  pool: TagImageCandidate[],
  aliases: string[],
): Promise<{ candidate: TagImageCandidate; verdict: TagImageVerdict }> {
  let firstRefusal: { candidate: TagImageCandidate; verdict: TagImageVerdict } | null = null
  for (const c of pool) {
    let v = tagImageVerdict(tag, c, aliases)
    if (v.decision === 'review' && (c.source === 'wikidata:p18' || c.source === 'wikimedia')) {
      if ((await depictsNamedPerson(c.sourceRef)) === true) {
        c.depictsNamedPerson = true
        v = tagImageVerdict(tag, c, aliases)
      }
    }
    if (v.decision === 'review') return { candidate: c, verdict: v }
    firstRefusal ??= { candidate: c, verdict: v }
  }
  return firstRefusal!
}

/** Register the asset, returning its id. It NEVER links — see below. */
async function registerAsset(
  supabase: SupabaseClient,
  input: {
    url: string
    source: TagImageSource
    sourceRef: string
    license: string | null
    attribution: string | null
    alt: string
    width?: number
    height?: number
    bytes?: number
  },
): Promise<string | null> {
  const canonical = canonicaliseUrl(input.url)
  if (!canonical) return null
  const urlHash = await sha256Hex(canonical)

  const row: Record<string, unknown> = {
    url_hash: urlHash,
    url: canonical,
    source: input.source,
    source_ref: input.sourceRef,
    license: input.license,
    attribution: input.attribution,
    alt_text: input.alt,
    alt_provenance: 'imported',
    last_seen_at: new Date().toISOString(),
  }
  if (input.width) row.width = input.width
  if (input.height) row.height = input.height
  if (input.bytes) row.bytes = input.bytes

  const { data, error } = await supabase
    .from('image_assets')
    .upsert(row, { onConflict: 'url_hash' })
    .select('id')
    .single()
  if (error || !data) {
    console.warn('[tag-imagery] asset upsert failed', error?.message)
    return null
  }

  // THE LINK IS NOT CLAIMED HERE, and that is the whole reason this function
  // only registers. Two constraints decide it:
  //
  //   * A REVIEW PROPOSAL must never claim it. `tag_cover_one_tag_uniq` would
  //     then let a candidate nobody approved hold the picture against every
  //     other tag indefinitely; the apply arm claims it at approval instead.
  //   * A PUBLISH must claim it in the SAME TRANSACTION as the six image
  //     columns. Inserting it here and writing the columns afterwards means a
  //     contract refusal (unlicensed, non-https, stock-on-adult) leaves a live
  //     cover link on a tag whose `image_url` is still null -- an orphan that
  //     holds the asset hostage against every other tag while rendering
  //     nowhere. `tag_image_apply(p_asset_id => ...)` does both or neither.
  return data.id as string
}

/**
 * Fetch the bytes and mirror them to R2.
 *
 * Mirroring rather than hotlinking, for two reasons that are not about speed:
 * Commons asks callers not to hotlink at volume, and `img.queer.guide` keys are
 * content-addressed (`<sha256>.<ext>`), so two tags that find the same picture
 * collapse to ONE object -- which is the storage-layer half of the
 * no-duplicates rule, underneath the unique index.
 */
async function mirror(url: string): Promise<{ url: string; bytes: number } | null> {
  const res = await fetch(url, { headers: { 'User-Agent': WP_UA } })
  if (!res.ok) return null
  const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
  if (!ALLOWED_TYPES.has(type)) return null
  const buf = new Uint8Array(await res.arrayBuffer())
  if (buf.byteLength < 1000 || buf.byteLength > MAX_BYTES) return null
  const mirrored = await mirrorImageToR2(buf, type, 'tag-images')
  return mirrored ? { url: mirrored, bytes: buf.byteLength } : null
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return corsResponse(req)

  const supabase = getServiceClient()
  const gate = await requireInternalOrAdmin(req, supabase)
  if (gate instanceof Response) return gate

  const body = await req.json().catch(() => ({}))
  const batchSize = Math.min(Math.max(Number(body.batch_size ?? 20), 1), 100)
  const dryRun = body.dry_run === true
  const requestedTier: Tier = TIERS.includes(body.tier) ? body.tier : 'p18'
  const onlySlug: string | null = typeof body.slug === 'string' ? body.slug : null
  // Page within one operator run. Neither a queued nor a refused tag leaves the
  // `image_url is null` list, so without an offset every batch re-offered the
  // same head: queued tags were re-mirrored, and a refused tag took a miss per
  // batch until the third stamped it `data_unavailable` for every tier.
  const offset = Math.max(Number(body.offset ?? 0) || 0, 0)

  if (!dryRun && !logoMirrorConfigured()) {
    return errorResponse(
      'IMAGE_CDN_BASE_URL / IMAGE_CDN_ADMIN_SECRET is not configured — cannot mirror to R2. '
        + 'Set it (to the image-cdn Worker ADMIN_SECRET) or pass dry_run:true.',
      500,
      req,
    )
  }

  // ── Curated tier ──────────────────────────────────────────────────────────
  // An operator names the exact Commons file for a tag after looking at it.
  // It bypasses the work list's `seo_indexable` filter on purpose: the tags a
  // reader meets in the interests & boundaries checklist are mostly not
  // indexable, and the search tiers can never reach them. Every other guard
  // still runs and every pick still QUEUES -- nothing here publishes.
  if (body.tier === 'curated') {
    const picks = Array.isArray(body.picks) ? body.picks.slice(0, 50) : []
    const results: RowResult[] = []
    let queued = 0
    let refused = 0
    let errors = 0
    for (const pick of picks as Array<{
      slug?: string
      file?: string
      alt?: string
      source?: string
      item_uuid?: string
      author?: string
      license_id?: string
      image_base64?: string
      content_type?: string
    }>) {
      const slug = String(pick.slug ?? '')
      const file = String(pick.file ?? '')
      const alt = String(pick.alt ?? '').trim()
      const isEnvato = pick.source === 'envato'
      if (!slug || alt.length < 8 || (isEnvato ? !pick.item_uuid || !pick.image_base64 || !pick.author : !file.startsWith('File:'))) {
        results.push({ slug, tier: 'curated', decision: 'refused', why: 'bad_pick' })
        refused++
        continue
      }
      try {
        const { data: tag } = await supabase
          .from('unified_tags')
          .select('id, slug, name, category, is_adult, is_sensitive, wikidata_id, enrichment_status')
          .eq('slug', slug)
          .eq('status', 'active')
          .is('image_url', null)
          .maybeSingle()
        if (!tag) {
          results.push({ slug, tier: 'curated', decision: 'skipped', why: 'not_active_or_has_image' })
          continue
        }
        if (isEnvato) {
          // Envato's licensed-download link expires in minutes, so the operator
          // passes the licensed file's BYTES, not a URL. Mirrored first because
          // the review row must point at our copy, never at Envato's.
          const type = String(pick.content_type ?? 'image/jpeg').toLowerCase()
          const bytes = Uint8Array.from(atob(String(pick.image_base64)), (ch) => ch.charCodeAt(0))
          if (!ALLOWED_TYPES.has(type) || bytes.byteLength < 1000 || bytes.byteLength > MAX_BYTES) {
            results.push({ slug, tier: 'curated', decision: 'refused', why: `bad_envato_file:${type}:${bytes.byteLength}` })
            refused++
            continue
          }
          const candidate: TagImageCandidate = {
            url: 'https://pending-mirror.invalid/',
            source: 'envato',
            sourceRef: `envato:${pick.item_uuid}${pick.license_id ? `#license:${pick.license_id}` : ''}`,
            text: alt,
            license: 'Envato Elements License',
            attribution: `${pick.author} / Envato Elements`,
          }
          const verdict = tagImageVerdict(tag as TagRow, candidate, [], true)
          if (verdict.decision === 'refuse') {
            results.push({ slug, tier: 'curated', decision: 'refused', why: verdict.why })
            refused++
            continue
          }
          if (dryRun) {
            results.push({ slug, tier: 'curated', decision: 'queued', why: `dry_run:${verdict.why}` })
            queued++
            continue
          }
          const mirroredUrl = await mirrorImageToR2(bytes, type, 'tag-images')
          if (!mirroredUrl) {
            results.push({ slug, tier: 'curated', decision: 'error', why: 'mirror_failed' })
            errors++
            continue
          }
          candidate.url = mirroredUrl
          const outcome = await mirrorAndQueue(
            supabase, tag as TagRow, 'curated', candidate, verdict, results, alt,
            { url: mirroredUrl, bytes: bytes.byteLength },
          )
          if (outcome === 'queued') queued++
          else if (outcome === 'error') errors++
          continue
        }
        const info = await commonsFileInfo(file)
        if (!info) {
          results.push({ slug, tier: 'curated', decision: 'error', why: 'commons_unreadable' })
          errors++
          continue
        }
        const candidate: TagImageCandidate = {
          url: info.url,
          source: 'wikimedia',
          sourceRef: file,
          text: info.description,
          license: info.license,
          attribution: info.attribution,
          width: info.width,
          height: info.height,
        }
        if ((await depictsNamedPerson(file)) === true) candidate.depictsNamedPerson = true
        const verdict = tagImageVerdict(tag as TagRow, candidate, [], true)
        if (verdict.decision === 'refuse') {
          results.push({ slug, tier: 'curated', decision: 'refused', why: verdict.why, url: info.url })
          refused++
          continue
        }
        if (dryRun) {
          results.push({ slug, tier: 'curated', decision: 'queued', why: `dry_run:${verdict.why}`, url: info.url })
          queued++
          continue
        }
        const outcome = await mirrorAndQueue(
          supabase, tag as TagRow, 'curated', candidate, verdict, results, alt,
        )
        if (outcome === 'queued') queued++
        else if (outcome === 'error') errors++
      } catch (err) {
        results.push({ slug, tier: 'curated', decision: 'error', why: String(err).slice(0, 160) })
        errors++
      }
    }
    return jsonResponse({ tier: 'curated', dry_run: dryRun, considered: picks.length, queued, refused, errors, results }, 200, req)
  }

  // ── Work list ─────────────────────────────────────────────────────────────
  // Indexable, active, no image yet, highest usage first -- the pages a reader
  // actually meets. A tag whose enrichment_status records a terminal
  // `data_unavailable` is excluded so an unresolvable entry leaves the pool
  // instead of being re-probed nightly forever.
  let q = supabase
    .from('unified_tags')
    .select('id, slug, name, category, is_adult, is_sensitive, wikidata_id, enrichment_status')
    .eq('status', 'active')
    .eq('seo_indexable', true)
    .is('image_url', null)
    .order('usage_count', { ascending: false, nullsFirst: false })
    .order('id', { ascending: true })
    .range(offset, offset + batchSize - 1)
  if (onlySlug) q = q.eq('slug', onlySlug)
  if (requestedTier === 'p18') q = q.not('wikidata_id', 'is', null)

  const { data: rows, error: rowsErr } = await q
  if (rowsErr) {
    return errorResponse(rowsErr.message, 500, req)
  }

  const candidates = (rows ?? []) as TagRow[]

  // A tag with an open proposal is waiting for a human. Searching it again
  // mirrors a second copy to R2 only for the insert to hit uq_erq_open.
  const openReview = new Set<string>()
  if (candidates.length > 0) {
    const { data: open, error: openErr } = await supabase
      .from('entity_review_queue')
      .select('entity_id')
      .eq('entity_type', 'tag')
      .eq('field', 'image_url')
      .eq('status', 'open')
      .in('entity_id', candidates.map((t) => t.id))
    if (openErr) return errorResponse(openErr.message, 500, req)
    for (const o of open ?? []) openReview.add((o as { entity_id: string }).entity_id)
  }

  const eligible = candidates.filter(
    (t) =>
      !openReview.has(t.id) &&
      (t.enrichment_status as Record<string, { state?: string }> | null)?.tag_image?.state !==
        'data_unavailable',
  )

  // Disowned Wikidata identifiers, read once. A QID in here has already been
  // established to point at the wrong entity, so its P18 is not evidence.
  const disowned = new Set<string>()
  if (requestedTier === 'p18' && eligible.length > 0) {
    const { data: audit } = await supabase
      .from('tag_wikidata_repair_audit')
      .select('tag_id')
      .in(
        'tag_id',
        eligible.map((t) => t.id),
      )
    for (const a of audit ?? []) disowned.add((a as { tag_id: string }).tag_id)
  }

  // Approved aliases, for tier-2 corroboration. Unapproved aliases are not
  // trusted for auto-tagging on this platform, so they are not trusted here.
  const aliasesByTag = new Map<string, string[]>()
  if (requestedTier !== 'p18' && eligible.length > 0) {
    const { data: aliases } = await supabase
      .from('tag_aliases')
      .select('canonical_tag_id, alias')
      .eq('review_status', 'approved')
      .in(
        'canonical_tag_id',
        eligible.map((t) => t.id),
      )
    for (const a of aliases ?? []) {
      const row = a as { canonical_tag_id: string; alias: string }
      const list = aliasesByTag.get(row.canonical_tag_id) ?? []
      list.push(row.alias)
      aliasesByTag.set(row.canonical_tag_id, list)
    }
  }

  const results: RowResult[] = []
  let queued = 0
  let refused = 0
  let errors = 0

  for (const tag of eligible) {
    try {
      // Every tier yields a POOL, and the first candidate that passes the guard
      // wins. Judging only hits[0] refused 19 of 30 stock tags on 2026-11-29
      // (`food`, `dance`) because the top photo's alt text lacked the word
      // while the next one had it -- and each refusal counts toward the
      // terminal `data_unavailable` stamp, so top-1 wrote tags off.
      let pool: TagImageCandidate[] = []

      if (requestedTier === 'p18') {
        if (!tag.wikidata_id) {
          results.push({ slug: tag.slug, tier: 'p18', decision: 'skipped', why: 'no_qid' })
          continue
        }
        if (disowned.has(tag.id)) {
          results.push({ slug: tag.slug, tier: 'p18', decision: 'skipped', why: 'qid_disowned' })
          continue
        }
        const file = await p18File(tag.wikidata_id)
        if (!file) {
          results.push({ slug: tag.slug, tier: 'p18', decision: 'refused', why: 'no_p18' })
          refused++
          await bumpMiss(supabase, tag, 'no_p18', dryRun)
          continue
        }
        const info = await commonsFileInfo(file)
        if (!info) {
          results.push({ slug: tag.slug, tier: 'p18', decision: 'error', why: 'commons_unreadable' })
          errors++
          continue
        }
        pool = [{
          url: info.url,
          source: 'wikidata:p18',
          sourceRef: file,
          text: info.description,
          license: info.license,
          attribution: info.attribution,
          width: info.width,
          height: info.height,
        }]
      } else if (requestedTier === 'commons') {
        const hits = await fetchFromWikimedia(tag.name, 600, 400)
        pool = hits.map((h) => ({
          url: h.url,
          source: 'wikimedia' as const,
          sourceRef: h.source_id || h.alt,
          text: `${h.alt} ${h.source_id}`,
          license: h.license ?? null,
          attribution: h.photographer || null,
          width: h.width,
          height: h.height,
        }))
      } else {
        const pexelsKey = Deno.env.get('PEXELS_API_KEY')
        const unsplashKey = Deno.env.get('UNSPLASH_ACCESS_KEY')
        const hits = [
          ...(pexelsKey ? await fetchFromPexels(pexelsKey, tag.name, STOCK_PER_SOURCE) : []),
          ...(unsplashKey ? await fetchFromUnsplash(unsplashKey, tag.name, STOCK_PER_SOURCE) : []),
        ]
        pool = hits.map((h) => ({
          url: h.url,
          source: h.source === 'unsplash' ? ('unsplash' as const) : ('pexels' as const),
          sourceRef: `${h.source}:${h.source_id}`,
          text: h.alt,
          license: h.license ?? (h.source === 'unsplash' ? 'Unsplash License' : 'Pexels License'),
          attribution: h.photographer || null,
          width: h.width,
          height: h.height,
        }))
      }

      if (pool.length === 0) {
        results.push({ slug: tag.slug, tier: requestedTier, decision: 'refused', why: 'no_hits' })
        refused++
        // A stock search with no hits says nothing about the tag, so only the
        // Commons tier counts it (unchanged behaviour).
        if (requestedTier === 'commons') await bumpMiss(supabase, tag, 'no_hits', dryRun)
        continue
      }

      const { candidate, verdict } = await pickCandidate(tag, pool, aliasesByTag.get(tag.id) ?? [])

      if (verdict.decision === 'refuse') {
        results.push({
          slug: tag.slug,
          tier: requestedTier,
          decision: 'refused',
          why: verdict.why,
          url: candidate.url,
        })
        refused++
        await bumpMiss(supabase, tag, verdict.why, dryRun)
        continue
      }

      if (dryRun) {
        results.push({
          slug: tag.slug,
          tier: requestedTier,
          decision: 'queued',
          why: `dry_run:${verdict.why}`,
          url: candidate.url,
        })
        queued++
        continue
      }

      const outcome = await mirrorAndQueue(supabase, tag, requestedTier, candidate, verdict, results)
      if (outcome === 'queued') queued++
      else if (outcome === 'error') errors++
    } catch (err) {
      results.push({
        slug: tag.slug,
        tier: requestedTier,
        decision: 'error',
        why: String(err).slice(0, 160),
      })
      errors++
    }
  }

  return jsonResponse({
      // The tier is reported because an engine that works a different list than
      // the one it was asked for is indistinguishable from a healthy one.
      tier: requestedTier,
      dry_run: dryRun,
      considered: candidates.length,
      eligible: eligible.length,
      // No `published` key. It would be structurally zero now that every tier
      // queues, and a counter that can only ever read zero is worse than its
      // absence -- a reader cannot tell it from an engine that published
      // nothing today.
      queued,
      refused,
      errors,
    results,
  }, 200, req)
})

/**
 * Mirror a candidate to R2, register it, and open ONE review row. Shared by
 * the search tiers and the curated tier so both write the identical proposal
 * shape `_apply_review_value`'s `tag_image` arm reads.
 */
async function mirrorAndQueue(
  supabase: SupabaseClient,
  tag: TagRow,
  tier: Tier,
  candidate: TagImageCandidate,
  verdict: Extract<TagImageVerdict, { decision: 'review' }>,
  results: RowResult[],
  altOverride?: string,
  premirrored?: { url: string; bytes: number },
): Promise<'queued' | 'skipped' | 'error'> {
  const mirrored = premirrored ?? (await mirror(candidate.url))
  if (!mirrored) {
    // Deliberately NOT a miss. A mirror failure is about transport, not
    // about whether the tag has a picture, and stamping it would write the
    // tag off for a reason that has nothing to do with it -- the mistake
    // that stamped 6,498 venues `logo_fetched_at` while the token was dead.
    results.push({
      slug: tag.slug,
      tier,
      decision: 'error',
      why: 'mirror_failed',
      url: candidate.url,
    })
    return 'error'
  }

  const alt = altOverride ?? (candidate.text.slice(0, 300) || `${tag.name}.`)
  const assetId = await registerAsset(
    supabase,
    {
      url: mirrored.url,
      source: candidate.source,
      sourceRef: candidate.sourceRef,
      license: candidate.license,
      attribution: candidate.attribution,
      alt,
      width: candidate.width,
      height: candidate.height,
      bytes: mirrored.bytes,
    },
  )
  if (!assetId) {
    results.push({
      slug: tag.slug,
      tier,
      decision: 'error',
      why: 'asset_register_failed',
      url: mirrored.url,
    })
    return 'error'
  }

  // EVERY TIER QUEUES. The guard has no `publish` verdict since 2026-10-11,
  // so there is no branch here and no call to `tag_image_apply` -- the
  // approval path (`_apply_review_value`'s `tag_image` arm, 99991791617122)
  // writes all six columns and claims the asset link when a human approves.
  // `tag_image_apply` stays in the database unused rather than being dropped
  // in the same change that stopped calling it.
  const { error: qErr } = await supabase.from('entity_review_queue').insert({
    entity_type: 'tag',
    entity_id: tag.id,
    field: 'image_url',
    proposed_value: {
      url: mirrored.url,
      alt,
      source: candidate.source,
      license: candidate.license,
      attribution: candidate.attribution,
      explicit: verdict.explicit,
      asset_id: assetId,
      upstream: candidate.url,
      source_ref: candidate.sourceRef,
    },
    // A flat 0.6, not a per-tier score. The tier-1 measurement is what
    // retired auto-publish, so ranking P18 above a keyword hit would put
    // the worst-performing tier at the top of a reviewer's queue.
    confidence: 0.6,
    model: `tag-imagery:${tier}`,
    status: 'open',
  })
  if (qErr) {
    // 23505 against uq_erq_open means a proposal is already open for this
    // tag -- a skip, not a failure. The database enforcing the invariant
    // the pre-check could not see.
    const skip = qErr.message.includes('duplicate key')
    results.push({
      slug: tag.slug,
      tier,
      decision: skip ? 'skipped' : 'error',
      why: skip ? 'already_queued' : `queue_failed:${qErr.message.slice(0, 120)}`,
      url: mirrored.url,
    })
    return skip ? 'skipped' : 'error'
  }
  results.push({
    slug: tag.slug,
    tier,
    decision: 'queued',
    why: verdict.why,
    url: mirrored.url,
  })
  return 'queued'
}

/**
 * Record a decision ABOUT THE TAG, and only that.
 *
 * Three strikes stamp a terminal `data_unavailable` so the selector stops
 * offering the row. Transport failures never reach here: counting an outage as
 * evidence about the entity is how 6,498 venues were stamped `logo_fetched_at`
 * while the logo.dev token was dead and written off permanently.
 */
async function bumpMiss(
  supabase: SupabaseClient,
  tag: TagRow,
  why: string,
  dryRun: boolean,
): Promise<void> {
  if (dryRun) return
  // The increment is SERVER-SIDE. The read-modify-write this replaced
  // (`select enrichment_status` -> `attempts + 1` -> `update`) loses a count
  // whenever two batches touch one tag, and an undercounted attempt means the
  // terminal sentinel never fires and the row is re-probed forever. The RPC
  // also declares the actor, which a direct write cannot on a `human_reviewed`
  // row. (The publish site this used to point at is gone; the same constraint
  // is why the approval path goes through `_apply_review_value`.)
  const { error } = await supabase.rpc('tag_image_bump_miss', {
    p_tag_id: tag.id,
    p_why: why,
  })
  if (error) console.warn('[tag-imagery] bump_miss failed', error.message)
}
