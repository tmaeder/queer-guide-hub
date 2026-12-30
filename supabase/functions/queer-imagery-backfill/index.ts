import {
  getServiceClient,
  jsonResponse,
  errorResponse,
  corsResponse,
  requireInternalOrAdmin,
} from '../_shared/supabase-client.ts'
import { hasValidWebhookSecret } from '../_shared/webhook-auth.ts'
import { withErrorReporting } from '../_shared/report-api-error.ts'
import {
  scoreImage,
  scoreQueerPlaceImage,
  QUEER_PLACE_MIN,
} from '../_shared/scoreImage.ts'
import { upsertImageAsset, deriveImageFormat } from '../_shared/image-assets.ts'
import { cityPhotoIsGrounded, validCityPhotoPoint } from '../_shared/city-photo-grounding.ts'
import {
  type ImageResult,
  WP_UA,
  fetchFromPexels,
  fetchFromUnsplash,
  fetchFromWikimedia,
  storeImageToStorage,
} from '../_shared/image-search.ts'

type SupabaseClient = ReturnType<typeof getServiceClient>

// Queer-first imagery for cities/countries and archival history milestones.
// Event artwork uses the source-owned event-image-backfill worker.
// Archival Commons photos are Wikimedia-only, scored by
// title/place/year overlap, persecution content excluded by the selector).
//
// Unlike fetch-images (which fills generic skyline/landmark stock), this only
// accepts an image whose alt text proves BOTH a queer signal AND a place name
// (scoreQueerPlaceImage's dual gate). A hit overwrites the entity's image; a
// miss leaves the existing image untouched — we never null an image. Every
// processed entity (hit or miss) writes an enrichment_log row, which is the
// resumable cursor: the selector RPC excludes anything already logged, so hits
// and misses both advance without any stamp-write to the entity table (avoids
// storming trg_search_documents_* on the disk-constrained DB).
//
// Auth: X-Webhook-Secret (cron) or admin/service-role, mirroring the other
// *-quality functions so pg_cron can drive it with the Vault secret.

const STEP = 'queer_image_backfill'
const PACE_MS = 1200

type EntityType = 'city' | 'country' | 'milestone'
const VALID: EntityType[] = ['city', 'country', 'milestone']

interface DueRow {
  id: string
  name: string
  country_name: string | null
  capital: string | null
  current_image_url: string | null
  /** Milestones: event-specific Wikipedia source article — grounded lead-image lookup. */
  wiki_url: string | null
  latitude?: number | string | null
  longitude?: number | string | null
  source_updated_at?: string | null
  image_flagged?: boolean | null
  curated_image_url?: string | null
}

/** Build place-connected queer queries per entity type. */
function buildQueries(t: EntityType, row: DueRow): string[] {
  const name = row.name?.trim() ?? ''
  const country = row.country_name?.trim() ?? ''
  const capital = row.capital?.trim() ?? ''
  if (t === 'country') {
    return [
      capital ? `${capital} ${name} pride parade rainbow` : `${name} pride parade rainbow`,
      `${name} LGBTQ pride march rainbow`,
      `${name} gay pride`,
    ].filter(Boolean)
  }
  if (t === 'milestone') {
    // capital carries the year, country_name the most-specific place label.
    // Archival Commons search: title verbatim first, then place/year-anchored.
    const year = capital
    return [
      name,
      country ? `${name} ${country}` : '',
      year ? `${stripTitleDecoration(name)} ${country} ${year}`.trim() : '',
    ].filter(Boolean)
  }
  // city
  return [
    country ? `${name} ${country} pride parade rainbow` : `${name} pride parade rainbow`,
    `${name} CSD gay pride`,
    `${name} gay village LGBTQ`,
  ].filter(Boolean)
}

const TITLE_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'into', 'over', 'first', 'world',
  'worlds', "world's", 'act', 'law', 'legal', 'between', 'across',
])

/** Significant title tokens (>3 chars, not stopwords, punctuation stripped). */
function significantTokens(title: string): string[] {
  return title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 3 && !TITLE_STOPWORDS.has(w))
}

/** Trailing "— Place" / "(Place)" decoration stripped for looser queries. */
function stripTitleDecoration(title: string): string {
  return title.replace(/\s*[—-]\s*[^—-]+$/, '').replace(/\s*\([^)]*\)\s*$/, '').trim()
}

/**
 * Commons Artist values are HTML. Strip tags to a fixpoint (single-pass regex
 * removal is bypassable — "<scr<script>ipt>"), then drop stray angle brackets.
 */
function stripHtml(value: string | undefined): string {
  let s = value ?? ''
  let prev: string
  do {
    prev = s
    s = s.replace(/<[^>]*>/g, '')
  } while (s !== prev)
  return s.replace(/[<>]/g, '').trim()
}

/** Non-photographic lead images (legal-status maps, flags, seals, coins) never display. */
const WIKI_IMAGE_REJECT = /\.svg|\.gif|\bmap\b|_map|locator|flag_of|coat_of_arms|logo|seal_of|\bcoin\b|banknote/i

/** UI chrome / decoration files that litter article media lists. */
const MEDIA_LIST_JUNK = /icon|stub|button|padlock|ambox|crystal|pictogram|symbol|commons-logo|wiki(?:media|news|quote|source|books)|\.ogg|\.webm|\.oga|\.pdf|\.tiff?|question_book|edit-|increase|decrease|disambig|magnify|loudspeaker|star[_.-]|checkmark/i

/** One Commons imageinfo call: canonical URL, dimensions, artist, license. */
async function commonsFileInfo(fileTitle: string): Promise<{
  url: string
  width: number
  height: number
  photographer: string | null
  license: string | null
} | null> {
  const res = await fetch(
    `https://commons.wikimedia.org/w/api.php?action=query&titles=${encodeURIComponent(fileTitle)}&prop=imageinfo&iiprop=url|size|extmetadata&iiurlwidth=1600&format=json`,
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
  return {
    url: info.thumburl ?? info.url,
    width: info.width ?? 0,
    height: info.height ?? 0,
    photographer: stripHtml(info.extmetadata?.Artist?.value) || null,
    license: info.extmetadata?.LicenseShortName?.value ?? null,
  }
}

function wikiImageResult(
  url: string,
  alt: string,
  sourceId: string,
  extra: { photographer?: string | null; license?: string | null; width?: number; height?: number },
): ImageResult {
  return {
    url,
    thumbnail: url,
    alt,
    photographer: extra.photographer ?? '',
    photographer_url: '',
    source: 'wikipedia',
    source_id: sourceId,
    license: extra.license ?? undefined,
    width: extra.width,
    height: extra.height,
    score: 100,
  }
}

/**
 * Grounded lookup against the milestone's OWN Wikipedia source article:
 * 1. the article's lead image (e.g. "Stonewall riots" → the Stonewall Inn);
 * 2. else the first photographic image from the article's media list — law
 *    articles often carry rally/wedding/court photos in the body even when the
 *    infobox holds no image.
 * Non-photographic files (maps, flags, seals, icons) are rejected; a null
 * return leaves the typographic card. Attribution comes from Commons
 * extmetadata so CC BY-SA credit renders on the detail page.
 */
async function wikiLeadImage(wikiUrl: string): Promise<ImageResult | null> {
  const m = wikiUrl.match(/^https?:\/\/([a-z-]+)\.(?:m\.)?wikipedia\.org\/wiki\/([^?#]+)/i)
  if (!m) return null
  const [, lang, title] = m
  // Wikimedia APIs reject UA-less requests — always send the project UA.
  const summaryRes = await fetch(
    `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${title}`,
    { headers: { 'User-Agent': WP_UA, Accept: 'application/json' } },
  )
  const summary = summaryRes.ok ? await summaryRes.json() : {}
  const lead = summary.originalimage ?? summary.thumbnail
  if (lead?.source && !WIKI_IMAGE_REJECT.test(lead.source) && (lead.width ?? 0) >= 400) {
    const fileMatch = lead.source.match(/\/([^/]+\.(?:jpe?g|png|webp))(?:\/|$)/i)
    const fileName = fileMatch ? decodeURIComponent(fileMatch[1]) : null
    let attribution: { photographer?: string | null; license?: string | null } = {}
    if (fileName) {
      try {
        attribution = (await commonsFileInfo(`File:${fileName}`)) ?? {}
      } catch { /* attribution is best-effort */ }
    }
    return wikiImageResult(lead.source, summary.title ?? '', fileName ?? title, {
      ...attribution,
      width: lead.width,
      height: lead.height,
    })
  }

  // No usable lead image — try the Wikidata item's P18 (image) claim.
  if (summary.wikibase_item) {
    try {
      const wdRes = await fetch(
        `https://www.wikidata.org/w/api.php?action=wbgetclaims&entity=${summary.wikibase_item}&property=P18&format=json`,
        { headers: { 'User-Agent': WP_UA, Accept: 'application/json' } },
      )
      if (wdRes.ok) {
        const wd = await wdRes.json()
        const p18 = wd?.claims?.P18?.[0]?.mainsnak?.datavalue?.value
        if (typeof p18 === 'string' && /\.(?:jpe?g|png)$/i.test(p18)
          && !WIKI_IMAGE_REJECT.test(p18) && !MEDIA_LIST_JUNK.test(p18)) {
          const info = await commonsFileInfo(`File:${p18}`)
          if (info && info.width >= 500) {
            return wikiImageResult(info.url, p18.replace(/\.[a-z]+$/i, ''), `File:${p18}`, info)
          }
        }
      }
    } catch { /* fall through */ }
  }

  // Last resort — scan the article body's media list.
  try {
    const listRes = await fetch(
      `https://${lang}.wikipedia.org/api/rest_v1/page/media-list/${title}`,
      { headers: { 'User-Agent': WP_UA, Accept: 'application/json' } },
    )
    if (!listRes.ok) return null
    const list = await listRes.json()
    const candidates = (list.items ?? [])
      .filter((it: { type?: string; title?: string }) =>
        it.type === 'image' &&
        /\.(?:jpe?g|png)$/i.test(it.title ?? '') &&
        !WIKI_IMAGE_REJECT.test(it.title ?? '') &&
        !MEDIA_LIST_JUNK.test(it.title ?? ''))
      .slice(0, 10)
    for (const c of candidates) {
      const info = await commonsFileInfo(c.title)
      if (!info || info.width < 500) continue
      const aspect = info.height > 0 ? info.width / info.height : 0
      if (aspect < 0.4 || aspect > 3.2) continue
      return wikiImageResult(info.url, c.title.replace(/^File:/, '').replace(/\.[a-z]+$/i, ''), c.title, info)
    }
  } catch { /* fall through */ }
  return null
}

/**
 * Historical-event scorer: generic quality/reject scoring plus a required
 * overlap between the milestone title and the image's description — a photo
 * that names neither the event nor its place/year is never accepted, no matter
 * how pretty. Wikimedia (archival) preferred over stock.
 */
function scoreMilestoneImage(img: ImageResult, row: DueRow): number {
  const base = scoreImage({
    alt: img.alt,
    width: img.width,
    height: img.height,
    source: img.source,
    subject: { name: row.name, country: row.country_name ?? undefined },
    subjectType: 'event',
  })
  if (!Number.isFinite(base)) return base
  const alt = (img.alt || '').toLowerCase()
  const matches = significantTokens(row.name).filter((t) => alt.includes(t)).length
  const placeHit = row.country_name ? alt.includes(row.country_name.toLowerCase()) : false
  const yearHit = row.capital ? alt.includes(row.capital) : false
  if (matches < 2 && !(matches >= 1 && (placeHit || yearHit))) return Number.NEGATIVE_INFINITY
  return base + matches * 10 + (yearHit ? 10 : 0) + (img.source === 'wikimedia' ? 15 : 0)
}

/** Highest finite-scoring candidate that clears the queer-place bar, or null. */
function pickBestQueer(candidates: ImageResult[]): ImageResult | null {
  let best: ImageResult | null = null
  for (const c of candidates) {
    if (!Number.isFinite(c.score)) continue
    if (!best || c.score > best.score) best = c
  }
  return best && best.score >= QUEER_PLACE_MIN ? best : null
}

async function findQueerImage(
  t: EntityType,
  row: DueRow,
  pK?: string,
  uK?: string,
): Promise<ImageResult | null> {
  const cityPoint = { latitude: row.latitude, longitude: row.longitude }
  if (t === 'city' && (!validCityPhotoPoint(cityPoint) || !row.source_updated_at || row.image_flagged || row.curated_image_url)) return null
  // Milestones: grounded article lead image first; keyword search is fallback.
  if (t === 'milestone' && row.wiki_url) {
    try {
      const lead = await wikiLeadImage(row.wiki_url)
      if (lead) return lead
    } catch { /* fall through to keyword search */ }
  }

  const scoreOf = (img: ImageResult) =>
    t === 'city' && !cityPhotoIsGrounded(img, cityPoint)
      ? Number.NEGATIVE_INFINITY
      : t === 'milestone'
      ? scoreMilestoneImage(img, row)
      : scoreQueerPlaceImage({
          alt: img.alt,
          width: img.width,
          height: img.height,
          source: img.source,
          name: row.name,
          requireSubjectName: t === 'city',
          country: row.country_name ?? undefined,
          capital: row.capital ?? undefined,
        })

  for (const query of buildQueries(t, row)) {
    const fetches: Promise<ImageResult[]>[] = [fetchFromWikimedia(query)]
    // Milestones are historical events: archival Commons only — stock-photo
    // libraries have nothing genuine to offer and mislead the scorer.
    if (t === 'country' && pK) fetches.push(fetchFromPexels(pK, query))
    if (t === 'country' && uK) fetches.push(fetchFromUnsplash(uK, query))
    const results = (await Promise.all(fetches)).flat()
    if (!results.length) continue
    for (const img of results) img.score = scoreOf(img)
    const best = pickBestQueer(results)
    if (best) return best
  }
  return null
}

/** True when another country, city, village or milestone already shows this photo. */
async function photoUsedElsewhere(supabase: SupabaseClient, id: string, img: ImageResult): Promise<boolean> {
  if (!img.source_id) return false
  for (const table of ['countries', 'cities', 'queer_villages', 'milestones']) {
    const { count } = await supabase.from(table).select('id', { head: true, count: 'exact' })
      .eq('image_metadata->>source', img.source).eq('image_metadata->>source_id', String(img.source_id)).neq('id', id)
    if ((count ?? 0) > 0) return true
  }
  return false
}

async function logProcessed(
  supabase: SupabaseClient,
  t: EntityType,
  id: string,
  outcome: 'done' | 'skipped',
  ms: number,
) {
  await supabase.from('enrichment_log').insert({
    entity_type: t,
    entity_id: id,
    step: STEP,
    status: outcome,
    duration_ms: ms,
  })
}

async function applyHit(
  supabase: SupabaseClient,
  t: EntityType,
  row: DueRow,
  best: ImageResult,
) {
  const prefix =
    t === 'country' ? 'country-images'
    : t === 'milestone' ? 'milestone-images'
    : 'city-images'
  const storedUrl = await storeImageToStorage(supabase, best.url, prefix, `${t}s`, row.id)

  if (t === 'milestone') {
    const { data: cur } = await supabase.from('milestones').select('image_metadata').eq('id', row.id).single()
    const prevMeta = (cur?.image_metadata && typeof cur.image_metadata === 'object') ? cur.image_metadata as Record<string, unknown> : {}
    await supabase.from('milestones').update({
      image_url: storedUrl,
      image_metadata: {
        ...prevMeta,
        thumbnail: best.thumbnail,
        alt: best.alt,
        photographer: best.photographer,
        photographer_url: best.photographer_url,
        source: best.source,
        source_id: best.source_id,
        license: best.license,
        score: best.score,
        previous_image_url: row.current_image_url ?? null,
        stored_locally: storedUrl !== best.url,
        updated_at: new Date().toISOString(),
      },
      updated_at: new Date().toISOString(),
    }).eq('id', row.id)
  } else {
    const table = t === 'country' ? 'countries' : 'cities'
    // Read the row's current metadata so we merge rather than clobber it, and
    // record previous_image_url for reversible rollback.
    const { data: cur } = await supabase.from(table).select('image_metadata').eq('id', row.id).single()
    const prevMeta = (cur?.image_metadata && typeof cur.image_metadata === 'object') ? cur.image_metadata as Record<string, unknown> : {}
    const metadata = {
      ...prevMeta,
      thumbnail: best.thumbnail,
      alt: best.alt,
      photographer: best.photographer,
      photographer_url: best.photographer_url,
      source: best.source,
      source_id: best.source_id,
      license: best.license,
      score: best.score,
      has_queer_content: true,
      queer_backfill: true,
      previous_image_url: row.current_image_url ?? null,
      stored_locally: storedUrl !== best.url,
      updated_at: new Date().toISOString(),
    }
    const update = supabase.from(table).update({
      image_url: storedUrl,
      image_metadata: metadata,
      image_flagged: false,
      updated_at: new Date().toISOString(),
    }).eq('id', row.id)
    if (t === 'city') {
      const { data: changed, error } = await update.eq('updated_at', row.source_updated_at).select('id').maybeSingle()
      if (error) throw new Error(error.message)
      if (!changed || Array.isArray(changed) || changed.id !== row.id) return null
    } else {
      await update
    }
  }

  await upsertImageAsset(supabase, {
    url: storedUrl,
    source: 'scraper',
    source_ref: `${best.source}:${best.source_id}`,
    license: best.license ?? null,
    attribution: best.photographer ?? null,
    alt_text: best.alt ?? null,
    alt_provenance: 'imported',
    width: best.width ?? null,
    height: best.height ?? null,
    format: deriveImageFormat(storedUrl) ?? deriveImageFormat(best.url),
    entity_type: t,
    entity_id: row.id,
    role: 'cover',
  })
  return storedUrl
}

Deno.serve(withErrorReporting('queer-imagery-backfill', async (req) => {
  if (req.method === 'OPTIONS') return corsResponse(req)

  const supabase = getServiceClient()
  if (!hasValidWebhookSecret(req, 'IMAGE_QUALITY_WEBHOOK_SECRET')) {
    const auth = await requireInternalOrAdmin(req, supabase)
    if (auth instanceof Response) return auth
  }

  try {
    const body = await req.json().catch(() => ({}))
    if ((body.entity_type ?? body.entityType) === 'event') {
      return errorResponse('Event artwork requires a registered event source. Use event-image-backfill.', 409, req)
    }
    const entityType = (body.entity_type ?? body.entityType) as EntityType
    if (!VALID.includes(entityType)) {
      return errorResponse(`entity_type required, one of: ${VALID.join(', ')}`, 400, req)
    }
    const batchLimit = Math.max(1, Math.min(100, body.batch_size ?? body.batch_limit ?? 40))
    const dryRun = body.dry_run === true

    const pK = Deno.env.get('PEXELS_API_KEY') || undefined
    const uK = Deno.env.get('UNSPLASH_ACCESS_KEY') || undefined

    const { data: rows, error } = entityType === 'milestone'
      ? await supabase.rpc('milestones_due_for_quality_image', { p_limit: batchLimit })
      : await supabase.rpc('entities_due_for_queer_image', {
          p_entity_type: entityType,
          p_limit: batchLimit,
        })
    if (error) return errorResponse(`select: ${error.message}`, 500, req)
    const due = (rows ?? []) as DueRow[]
    if (due.length === 0) {
      return jsonResponse({ success: true, processed: 0, message: 'nothing due' }, 200, req)
    }
    if (entityType === 'city') {
      const { data: points, error: pointError } = await supabase.from('cities').select('id,name,latitude,longitude,updated_at,image_flagged,curated_image_url,countries(name)').in('id', due.map(row => row.id))
      if (pointError) return errorResponse(`city coordinates: ${pointError.message}`, 500, req)
      const byId = new Map((points ?? []).map(point => [point.id, point]))
      for (const row of due) {
        const point = byId.get(row.id)
        row.latitude = point?.latitude ?? null
        row.longitude = point?.longitude ?? null
        row.source_updated_at = point?.updated_at ?? null
        row.image_flagged = point?.image_flagged ?? null
        row.curated_image_url = point?.curated_image_url ?? null
        if (typeof point?.name === 'string') row.name = point.name
        const country = Array.isArray(point?.countries) ? point.countries.length === 1 ? point.countries[0] : null : point?.countries
        row.country_name = country?.name ?? null
      }
    }

    let hits = 0, misses = 0
    for (const row of due) {
      const started = Date.now()
      try {
        const found = await findQueerImage(entityType, row, pK, uK)
        // A photo is used once: one pride photo on 708 towns is how this went wrong before.
        const best = found && !(await photoUsedElsewhere(supabase, row.id, found)) ? found : null
        const accepted = best && (dryRun || await applyHit(supabase, entityType, row, best))
        if (accepted) hits++; else misses++
        if (!dryRun) await logProcessed(supabase, entityType, row.id, accepted ? 'done' : 'skipped', Date.now() - started)
      } catch (e) {
        misses++
        console.error(`queer-image ${entityType} ${row.name}:`, (e as Error).message)
        if (!dryRun) await logProcessed(supabase, entityType, row.id, 'skipped', Date.now() - started)
      }
      await new Promise((r) => setTimeout(r, PACE_MS))
    }

    return jsonResponse({
      success: true,
      entity_type: entityType,
      processed: due.length,
      hits,
      misses,
      dry_run: dryRun,
    }, 200, req)
  } catch (error) {
    console.error('queer-imagery-backfill:', error)
    return errorResponse((error as Error).message, 500, req)
  }
}))
