/**
 * Website photo helpers shared by venue-imagery and org-imagery: read the
 * og:image a site publishes, check its pixels for people, mirror it to R2 and
 * register the asset. Nothing here decides whether a photo may be shown; that
 * is `venue-image-guard.ts`.
 */

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.50.5'
import { r2PublicStorageUrl } from './r2-mirror-warm.ts'
import { WP_UA } from './image-search.ts'
import { decodeEntities } from './html-entities.ts'
import { canonicaliseUrl, sha256Hex } from './image-assets.ts'
import { mirrorImageToR2 } from './logo-mirror.ts'
import { imageSize } from './site-icon.ts'
import type { VenueImageCandidate } from './venue-image-guard.ts'

const MAX_BYTES = 6_000_000
const MAX_HTML_BYTES = 600_000
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

export async function fetchWithTimeout(url: string, ms: number, init: RequestInit = {}): Promise<Response | null> {
  try {
    return await fetch(r2PublicStorageUrl(url), { ...init, signal: AbortSignal.timeout(ms), redirect: 'follow' })
  } catch {
    return null
  }
}

export function metaContent(html: string, property: string): string | null {
  const re = new RegExp(
    `<meta[^>]+(?:property|name)=["']${property.replace(/[.*+?^${}()|[\]\\:]/g, '\\$&')}["'][^>]*>`,
    'i',
  )
  const tag = html.match(re)?.[0]
  if (!tag) return null
  return tag.match(/content=["']([^"']+)["']/i)?.[1]?.trim() ?? null
}

/**
 * Photos from a site's homepage, in the order worth trying: its og:image, then
 * the page's own photos (venuePagePhotoUrls). Each candidate's bytes are read
 * once: the guard needs the real pixel size (a declared width is a claim) and
 * the same bytes are what gets mirrored. Unreadable images are skipped.
 */
export async function websitePool(
  website: string,
  license = "Photo from the venue's website",
  maxImages = 5,
): Promise<{ pool: VenueImageCandidate[]; bytes: Map<string, { bytes: Uint8Array; type: string }> }> {
  const bytes = new Map<string, { bytes: Uint8Array; type: string }>()
  const page = await fetchWithTimeout(website, 10000, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; QueerGuideBot/1.0; +https://queer.guide)' },
  })
  if (!page?.ok) return { pool: [], bytes }
  const html = new TextDecoder().decode((await page.arrayBuffer()).slice(0, MAX_HTML_BYTES))
  const pageUrl = page.url || website
  const og = metaContent(html, 'og:image:secure_url') ?? metaContent(html, 'og:image') ?? metaContent(html, 'twitter:image')
  const urls: string[] = []
  for (const raw of [og ? decodeEntities(og) : null, ...venuePagePhotoUrls(html, pageUrl)]) {
    if (!raw) continue
    try {
      const u = new URL(raw, pageUrl).toString()
      if (!urls.includes(u)) urls.push(u)
    } catch { /* not a URL */ }
  }
  const host = (() => {
    try {
      return new URL(website).hostname.replace(/^www\./, '')
    } catch {
      return null
    }
  })()
  // The page's own title is what the guard checks names the entity.
  const title = metaContent(html, 'og:title') ?? html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim() ?? null
  const pool: VenueImageCandidate[] = []
  for (const imageUrl of urls.slice(0, maxImages)) {
    const img = await fetchWithTimeout(imageUrl, 15000, { headers: { 'User-Agent': WP_UA } })
    if (!img?.ok) continue
    const type = (img.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    const buf = new Uint8Array(await img.arrayBuffer())
    const size = imageSize(buf)
    bytes.set(imageUrl, { bytes: buf, type })
    const alt = og && imageUrl === urls[0] ? metaContent(html, 'og:image:alt') : null
    pool.push({
      url: imageUrl,
      source: 'venue_website',
      sourceRef: pageUrl,
      text: [title, alt].filter(Boolean).map((x) => decodeEntities(x!)).join(' '),
      license,
      attribution: host,
      width: size?.width,
      height: size?.height,
    })
  }
  return { pool, bytes }
}
/**
 * Photos a venue's own page shows, beyond its og:image, in the order worth
 * fetching: the JSON-LD business `image`, then `<img>` tags (largest declared
 * width first, from srcset or width attribute). URLs are resolved against the
 * page; data: and SVG are dropped. Every candidate still has to pass
 * venueImageVerdict on its measured pixels.
 */
export function venuePagePhotoUrls(html: string, pageUrl: string, max = 4): string[] {
  const out: Array<{ url: string; rank: number; order: number }> = []
  const add = (raw: string | undefined | null, rank: number) => {
    if (!raw) return
    const v = raw.trim().replace(/&amp;/g, '&')
    if (!v || v.startsWith('data:')) return
    try {
      const u = new URL(v, pageUrl)
      if (!/^https?:$/.test(u.protocol) || /\.svg$/i.test(u.pathname)) return
      out.push({ url: u.href, rank, order: out.length })
    } catch { /* not a URL */ }
  }

  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const walk = (n: unknown): void => {
        if (Array.isArray(n)) return n.forEach(walk)
        if (!n || typeof n !== 'object') return
        const o = n as Record<string, unknown>
        const types = [o['@type']].flat().map(String).join(' ')
        if (/LocalBusiness|Restaurant|BarOrPub|NightClub|Hotel|Store|Place|Organization|CafeOrCoffeeShop|HealthAndBeautyBusiness|DaySpa|SportsActivityLocation/i.test(types)) {
          for (const img of [o.image].flat()) {
            add(typeof img === 'string' ? img : (img as Record<string, unknown> | null)?.url as string, 1_000_000)
          }
        }
        walk(o['@graph'])
      }
      walk(JSON.parse(m[1]))
    } catch { /* malformed JSON-LD is not evidence */ }
  }

  for (const tag of html.match(/<img\b[^>]*>/gi) ?? []) {
    const attr = (name: string) => tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i'))?.[1]
    let best: { url: string; w: number } | null = null
    for (const part of (attr('srcset') ?? attr('data-srcset') ?? '').split(',')) {
      const [u, d] = part.trim().split(/\s+/)
      const w = Number(d?.match(/^(\d+)w$/)?.[1] ?? 0)
      if (u && (!best || w > best.w)) best = { url: u, w }
    }
    const declared = Number(attr('width') ?? 0)
    // A declared width under 400 is an icon or thumbnail; not worth a fetch.
    if (best) { if (Math.max(best.w, declared) >= 400 || !declared) add(best.url, Math.max(best.w, declared)) }
    else if (!declared || declared >= 400) add(attr('data-src') ?? attr('src'), declared)
  }

  const seen = new Set<string>()
  return out
    .sort((a, b) => b.rank - a.rank || a.order - b.order)
    .map((c) => c.url)
    .filter((u) => (seen.has(u) ? false : (seen.add(u), true)))
    .slice(0, max)
}


const CF_ACCOUNT_ID = Deno.env.get('CF_ACCOUNT_ID') || Deno.env.get('CLOUDFLARE_ACCOUNT_ID') || ''
const CF_AI_TOKEN = Deno.env.get('CF_AI_API_TOKEN') || Deno.env.get('CLOUDFLARE_API_TOKEN') || ''
const DETECT_MODEL = '@cf/facebook/detr-resnet-50'
/** Any person box at or above this score refuses the photo. */
export const PERSON_MIN_SCORE = 0.5

/**
 * Highest "person" score an object detector finds in the image, or null when
 * the check could not run. Callers treat null as a refusal: a photo is only
 * shown when it is known to contain no people.
 */
export async function personScore(bytes: Uint8Array): Promise<number | null> {
  if (!CF_ACCOUNT_ID || !CF_AI_TOKEN) return null
  try {
    const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}/ai/run/${DETECT_MODEL}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${CF_AI_TOKEN}`, 'Content-Type': 'application/octet-stream' },
      // A copy is an ArrayBuffer-backed view, which fetch accepts as a body.
      body: new Uint8Array(bytes),
      signal: AbortSignal.timeout(30_000),
    })
    if (!res.ok) {
      console.warn('[website-photo] detector', res.status, (await res.text()).slice(0, 200))
      return null
    }
    const data = await res.json()
    const boxes = (data?.result ?? []) as Array<{ label?: string; score?: number }>
    if (!Array.isArray(boxes)) return null
    return boxes.reduce((m, b) => (b.label === 'person' && (b.score ?? 0) > m ? b.score ?? 0 : m), 0)
  } catch (err) {
    console.warn('[website-photo] detector failed', String(err).slice(0, 200))
    return null
  }
}

export async function fetchBytes(url: string): Promise<{ bytes: Uint8Array; type: string } | null> {
  const res = await fetchWithTimeout(url, 20000, { headers: { 'User-Agent': WP_UA } })
  if (!res?.ok) return null
  const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
  return { bytes: new Uint8Array(await res.arrayBuffer()), type }
}

export async function mirrorBytes(buf: Uint8Array, type: string, folder: string): Promise<{ url: string; bytes: number } | null> {
  if (!ALLOWED_TYPES.has(type)) return null
  if (buf.byteLength < 1000 || buf.byteLength > MAX_BYTES) return null
  const url = await mirrorImageToR2(buf, type, folder)
  return url ? { url, bytes: buf.byteLength } : null
}

/**
 * Upserts the image_assets row. The entity/cover link is claimed at APPROVAL
 * by the review apply arm, never here: an unapproved proposal must not
 * decorate the entity.
 */
export async function registerAsset(
  supabase: SupabaseClient,
  c: VenueImageCandidate,
  mirrored: { url: string; bytes: number },
  alt: string,
): Promise<string | null> {
  const canonical = canonicaliseUrl(mirrored.url)
  if (!canonical) return null
  const row: Record<string, unknown> = {
    url_hash: await sha256Hex(canonical),
    url: canonical,
    source: c.source,
    source_ref: c.sourceRef,
    license: c.license,
    attribution: c.attribution,
    alt_text: alt,
    alt_provenance: 'imported',
    last_seen_at: new Date().toISOString(),
    bytes: mirrored.bytes,
  }
  if (c.width) row.width = c.width
  if (c.height) row.height = c.height
  const { data, error } = await supabase.from('image_assets').upsert(row, { onConflict: 'url_hash' }).select('id').single()
  if (error || !data) {
    console.warn('[website-photo] asset upsert failed', error?.message)
    return null
  }
  return data.id as string
}
