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

/** The og:image a site's homepage declares, as one candidate with its bytes. */
export async function websitePool(
  website: string,
  license = "Photo from the venue's website",
): Promise<{ pool: VenueImageCandidate[]; bytes?: Uint8Array; type?: string }> {
  const page = await fetchWithTimeout(website, 10000, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; QueerGuideBot/1.0; +https://queer.guide)' },
  })
  if (!page?.ok) return { pool: [] }
  const html = new TextDecoder().decode((await page.arrayBuffer()).slice(0, MAX_HTML_BYTES))
  const raw = metaContent(html, 'og:image:secure_url') ?? metaContent(html, 'og:image') ?? metaContent(html, 'twitter:image')
  if (!raw) return { pool: [] }
  let imageUrl: string
  try {
    imageUrl = new URL(decodeEntities(raw), page.url || website).toString()
  } catch {
    return { pool: [] }
  }
  // Read the bytes once: the guard needs the real pixel size, and the same
  // bytes are what gets mirrored. A declared og:image:width is a claim.
  const img = await fetchWithTimeout(imageUrl, 15000, { headers: { 'User-Agent': WP_UA } })
  if (!img?.ok) return { pool: [] }
  const type = (img.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
  const bytes = new Uint8Array(await img.arrayBuffer())
  const size = imageSize(bytes)
  const host = (() => {
    try {
      return new URL(website).hostname.replace(/^www\./, '')
    } catch {
      return null
    }
  })()
  return {
    bytes,
    type,
    pool: [{
      url: imageUrl,
      source: 'venue_website',
      sourceRef: page.url || website,
      text: [metaContent(html, 'og:title'), metaContent(html, 'og:image:alt')].filter(Boolean).map((x) => decodeEntities(x!)).join(' '),
      license,
      attribution: host,
      width: size?.width,
      height: size?.height,
    }],
  }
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
      body: bytes,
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
