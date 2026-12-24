import { r2PublicStorageUrl } from './r2-mirror-warm.ts'
import { imageSize, isAcceptableLogoType, pickSiteIcons, sameSiteOrCdn } from './site-icon.ts'
import { platformWebsiteClass, type PlatformRule } from './platform-domain.ts'
import { pngInk, needsInkPlate } from './png-luminance.ts'
import { decodeHtmlEntities } from './news-quality/html-entities.ts'

export const LOGO_QUALITY_VERSION = 2
export interface LogoBytes { bytes: Uint8Array; contentType: string }
export interface LogoCandidate extends LogoBytes {
  source: string; sourceUrl: string; width: number | null; height: number | null
  onInk: boolean; automatic: boolean
}
export interface LogoResolution {
  candidate: LogoCandidate | null
  reason: string
  website: string | null
  retry?: boolean
}

/** Unwrap only documented URL wrappers, with a depth bound and no network guesses. */
export function canonicalLogoWebsite(value: string | null | undefined): string | null {
  if (!value?.trim()) return null
  let raw = value.trim()
  for (let i = 0; i < 4; i++) {
    let u: URL
    try { u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`) } catch { return null }
    if (!publicLogoUrl(u.href)) return null
    if (u.hostname === 'translate.google.com' && u.pathname === '/website') {
      const target = u.searchParams.get('u')
      if (!target) return null
      raw = target
      continue
    }
    u.hash = ''
    return u.href
  }
  return null
}

export function publicLogoUrl(value: string): boolean {
  try {
    const u = new URL(value)
    const h = u.hostname.toLowerCase().replace(/\.$/, '')
    return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password &&
      (!u.port || ['80', '443'].includes(u.port)) && h.includes('.') &&
      !h.includes(':') && !/^[\d.]+$/.test(h) &&
      !/(^|\.)(localhost|local|internal|test|invalid)$/.test(h)
  } catch { return false }
}

function ownWebsite(url: string, site: string): boolean {
  try {
    const a = new URL(url).hostname.replace(/^www\./, '')
    const b = new URL(site).hostname.replace(/^www\./, '')
    return a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`)
  } catch { return false }
}

/** Bound redirects, time, and streamed bytes; validate each redirect destination. */
export async function fetchLogoResource(url: string, maxBytes: number, accept: string): Promise<{
  bytes: Uint8Array; contentType: string; url: string
} | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 7000)
  try {
    for (let hop = 0; hop < 5; hop++) {
      if (!publicLogoUrl(url)) return null
      const res = await fetch(r2PublicStorageUrl(url), {
        redirect: 'manual', signal: controller.signal,
        headers: { Accept: accept, 'User-Agent': 'QueerGuideBot/1.0 (+https://queer.guide/about)' },
      })
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const location = res.headers.get('location')
        await res.body?.cancel()
        if (!location) return null
        url = new URL(location, url).href
        continue
      }
      if (!res.ok || !res.body) { await res.body?.cancel(); return null }
      const htmlPrefix = accept === 'text/html'
      if (!htmlPrefix && Number(res.headers.get('content-length')) > maxBytes) { await res.body.cancel(); return null }
      const reader = res.body.getReader()
      const chunks: Uint8Array[] = []
      let size = 0
      while (true) {
        const part = await reader.read()
        if (part.done) break
        if (size + part.value.length > maxBytes) {
          await reader.cancel()
          if (!htmlPrefix) return null
          chunks.push(part.value.subarray(0, maxBytes - size))
          size = maxBytes
          break
        }
        size += part.value.length
        chunks.push(part.value)
      }
      const bytes = new Uint8Array(size)
      let at = 0
      for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.length }
      return { bytes, contentType: (res.headers.get('content-type') ?? '').split(';')[0].toLowerCase(), url }
    }
  } catch { /* temporary/unreachable upstream is handled by the caller */ }
  finally { clearTimeout(timer) }
  return null
}

function normalized(s: string): string {
  return s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}
export function logoIdentityMatches(name: string, text: string): boolean {
  const n = normalized(name), t = normalized(text)
  if (n.length >= 4 && (` ${t} `).includes(` ${n} `)) return true
  const tokens = n.split(' ').filter(w => w.length >= 4 && !['the', 'club', 'hotel', 'restaurant', 'association', 'center', 'centre', 'bar', 'cafe', 'event', 'pride'].includes(w))
  return tokens.length > 0 && tokens.every(w => (` ${t} `).includes(` ${w} `))
}

/** Never interpret "served by Wix/WordPress" as "depicts Wix/WordPress". */
export function genericLogoAsset(url: string): boolean {
  let path = url.toLowerCase()
  try { path = decodeURIComponent(new URL(url).pathname).toLowerCase() } catch { /* invalid rejected elsewhere */ }
  return /(?:^|[/_.-])(wordpress-logo|w-logo-blue|wmark|wix-logo|facebook-logo|instagram-logo|godaddy-logo|squarespace-logo|placeholder|spacer|tracking|sprite|default_thumb|og-image|opengraph|social-share|share-image)(?:[/_.-]|$)/i.test(path) ||
    /\/wp-includes\/images\/(?:w-logo|wordpress)/i.test(path) ||
    /\/wp-content\/plugins\/visual-portfolio\/assets\/images\/logo(?:[_.-]|$)/i.test(path)
}

const BENTO_IMAGE_TRANSFORMS = ['w', 'h', 'width', 'height', 'fit', 'auto', 'cs', 'bg', 'pad', 'q', 'dpr', 'fm', 'crop']

/** Fetch native asset bytes before trusting dimensions from a CDN transform. */
export function officialLogoOriginalUrls(raw: string, base: string): string[] {
  try {
    const u = new URL(raw, base), out: string[] = []
    if (!publicLogoUrl(u.href)) return []
    if (u.pathname === '/_next/image' && u.searchParams.has('url')) {
      const source = new URL(u.searchParams.get('url')!, u.origin)
      if (publicLogoUrl(source.href)) out.push(source.href)
    }
    if (u.hostname === 'images.getbento.com') {
      const original = new URL(u)
      for (const key of BENTO_IMAGE_TRANSFORMS) original.searchParams.delete(key)
      out.push(original.href)
    }
    if (u.hostname === 'static.wixstatic.com' && u.pathname.startsWith('/media/')) {
      const match = u.pathname.match(/^(\/media\/[^/]+\.(?:png|jpe?g|webp|gif|svg))/i)
      if (match) out.push(u.origin + decodeURIComponent(match[1]))
    }
    if (u.hostname === 'shopifycdn.com' || u.hostname.endsWith('.shopifycdn.com') || u.hostname.endsWith('.shopify.com') || u.pathname.includes('/cdn/shop/')) {
      const original = new URL(u)
      for (const key of ['width', 'height', 'crop']) original.searchParams.delete(key)
      original.pathname = original.pathname.replace(/_(?:\d+x\d*|small|medium|large|grande|compact)(?:@\dx)?(?=\.[a-z]+$)/i, '')
      out.push(original.href)
    }
    if (u.pathname.includes('/wp-content/uploads/')) {
      const original = new URL(u)
      original.pathname = original.pathname.replace(/-\d+x\d+(?=\.[a-z]+$)/i, '')
      out.push(original.href)
    }
    if (u.hostname === 'images.squarespace-cdn.com' && u.searchParams.has('format')) {
      const original = new URL(u)
      original.searchParams.delete('format')
      out.push(original.href)
    }
    out.push(u.href)
    return [...new Set(out)]
  } catch { return [] }
}

export function transformedLogoRequest(raw: string): boolean {
  try {
    const u=new URL(raw)
    return (u.pathname==='/_next/image'&&u.searchParams.has('url')) ||
      (u.hostname==='images.getbento.com'&&BENTO_IMAGE_TRANSFORMS.some(key=>u.searchParams.has(key))) ||
      (u.hostname==='static.wixstatic.com'&&u.pathname.includes('/v1/')) ||
      (u.hostname==='images.squarespace-cdn.com'&&u.searchParams.has('format')) ||
      ((u.pathname.includes('/cdn/shop/')||u.hostname.endsWith('.shopify.com'))&&
        (u.searchParams.has('width')||u.searchParams.has('height')||/_\d+x\d*(?:@\dx)?\.[a-z]+$/i.test(u.pathname)))
  } catch { return false }
}

export function safeLogoSvg(bytes: Uint8Array): boolean {
  const svg = new TextDecoder().decode(bytes).replace(/&#(x[0-9a-f]+|\d+);/gi, (_, code) => {
    const n = code.toLowerCase().startsWith('x') ? parseInt(code.slice(1), 16) : Number(code)
    return n <= 0x10ffff ? String.fromCodePoint(n) : ''
  })
  const internalPaintOnly = [...svg.matchAll(/url\s*\(([^)]*)\)/gi)]
    .every(m => /^#[\w.:-]+$/.test(m[1].trim().replace(/^['"]|['"]$/g, '')))
  return /<svg\b/i.test(svg) && /<\/(?:svg)>/i.test(svg) &&
    internalPaintOnly && !svg.includes('\\') &&
    !/<(?:[\w.-]+:)?(?:script|foreignObject|iframe|image|feImage|use|animate(?:Motion|Transform)?|set|discard)\b|<!DOCTYPE|<!ENTITY|<\?xml-stylesheet|\son[\w:-]+\s*=|\b(?:href|src)\s*=|@import|javascript:/i.test(svg)
}

export async function inspectLogoBytes(logo: LogoBytes): Promise<{
  valid: boolean; reason: string; width: number | null; height: number | null; onInk: boolean
}> {
  const no = (reason: string) => ({ valid: false, reason, width: null, height: null, onInk: false })
  if (logo.bytes.length < 100 || logo.bytes.length > 2 * 1024 * 1024) return no('invalid_byte_size')
  if (!isAcceptableLogoType(logo.contentType)) return no('unsupported_format')
  if (logo.contentType === 'image/svg+xml') {
    const svg = new TextDecoder().decode(logo.bytes)
    const colors = [...svg.matchAll(/(?:fill|stroke|stop-color)\s*[:=]\s*["']?\s*(#[0-9a-f]{3,8}|white|black|rgb\([^)]*\))/gi)].map(m => m[1].toLowerCase())
    const whiteOnly = colors.length > 0 && colors.every(c => /^(#fff|#ffffff|#ffffffff|white|rgb\(\s*255\s*,\s*255\s*,\s*255\s*\))$/.test(c))
    return safeLogoSvg(logo.bytes)
      ? { valid: true, reason: 'vector', width: null, height: null, onInk: whiteOnly }
      : no('unsafe_or_invalid_svg')
  }
  let size
  try { size = imageSize(logo.bytes) } catch { return no('invalid_image_header') }
  if (!size) return no('unmeasurable_image')
  if (Math.max(size.width, size.height) < 256 || Math.min(size.width, size.height) < 48) return { ...no('low_resolution'), ...size }
  if (size.width * size.height > 8_000_000 || Math.max(size.width / size.height, size.height / size.width) > 12) return no('invalid_dimensions')
  const ink = logo.contentType === 'image/png' && size.width * size.height <= 1_000_000 ? await pngInk(logo.bytes) : null
  if (logo.contentType === 'image/png' && size.width * size.height <= 1_000_000 && !ink) return { ...no('unreadable_or_transparent_png'), ...size }
  if (ink && ((ink.coverage > 0.99 && ink.colorRange < 4) || ink.coverage < 0.01)) return no('blank_or_tiny_mark')
  return { valid: true, reason: logo.contentType === 'image/png' && !ink ? 'pixel_quality_requires_review' : 'measured', ...size, onInk: needsInkPlate(ink) }
}

function jsonLdLogos(html: string, name: string, site: string): string[] {
  const out: string[] = []
  const walk = (node: unknown, depth = 0) => {
    if (!node || depth > 8) return
    if (Array.isArray(node)) { node.forEach(n => walk(n, depth + 1)); return }
    if (typeof node !== 'object') return
    const o = node as Record<string, unknown>
    const types = [o['@type']].flat().join(' ')
    if (/Organization|LocalBusiness|Restaurant|BarOrPub|Hotel|Store|Place|NightClub|PerformingGroup|NGO/i.test(types) &&
        typeof o.name === 'string' && logoIdentityMatches(name, o.name) &&
        (typeof o.url !== 'string' || sameSiteOrCdn(o.url, site))) {
      const logos = [o.logo].flat()
      for (const l of logos) {
        const raw = typeof l === 'string' ? l : (l as { url?: string; contentUrl?: string } | null)?.url ?? (l as {contentUrl?: string} | null)?.contentUrl
        if (raw) { try { out.push(new URL(raw, site).href) } catch { /* ignore */ } }
      }
    }
    // Publisher/provider/author are deliberately not evidence of this entity.
    for (const key of ['@graph', 'mainEntity']) walk(o[key], depth + 1)
  }
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { walk(JSON.parse(m[1])) } catch { /* malformed JSON-LD is not evidence */ }
  }
  return out
}

export function officialLogoCandidates(html: string, name: string, pageUrl: string, website: string) {
  const direct = jsonLdLogos(html, name, website).filter(url => sameSiteOrCdn(url, website))
    .map(url => ({ url, source: 'official_jsonld', automatic: true }))
  const title = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? ''
  const changedBusiness = /casino|sportsbook|betting|wettanbieter|domain.{0,12}(?:sale|verkauf)/i.test(title) &&
    !/casino|sportsbook|betting|wettanbieter/i.test(name)
  const header = html.match(/<header\b[^>]*>[\s\S]*?<\/header>/i)?.[0]
  const picks = pickSiteIcons(html, pageUrl, website)
  const headerPicks = header ? pickSiteIcons(header, pageUrl, website) : []
  const compactName = normalized(name).replace(/ /g, '')
  const brandedHost = compactName.length >= 5 && new URL(website).hostname.replace(/[^a-z0-9]/gi, '').includes(compactName)
  // An explicitly named header logo need not use a CSS class named "logo".
  // Keep portraits, sponsors and body artwork out of this additional path.
  if (header && logoIdentityMatches(name, decodeHtmlEntities(title))) {
    const attribute = (tag: string, key: string) => decodeHtmlEntities(
      tag.match(new RegExp(`\\s${key}\\s*=\\s*["']([^"']*)["']`, 'i'))?.[1] ?? '')
    let brandLink = false, scanned = 0, found = 0
    for (const match of header.slice(0, 160_000).matchAll(/<a\b[^>]*>|<\/a\s*>|<img\b[^>]*>/gi)) {
      if (++scanned > 120 || found >= 3) break
      const tag = match[0]
      if (/^<\/a/i.test(tag)) { brandLink = false; continue }
      if (/^<a\b/i.test(tag)) {
        const identity = attribute(tag, 'class') + ' ' + attribute(tag, 'id')
        brandLink = false
        if (/(?:^|[\s_-])(?:logo|branding)(?:[\s_-]|$)/i.test(identity) && !/partner|sponsor|press|carousel/i.test(tag)) {
          try {
            const link = new URL(attribute(tag, 'href'), pageUrl)
            brandLink = link.origin === new URL(pageUrl).origin && /^\/(?:index\.(?:html?|php))?$/.test(link.pathname)
          } catch { /* An invalid brand link cannot qualify an image. */ }
        }
        continue
      }
      const alt = attribute(tag, 'alt')
      if (!logoIdentityMatches(name, alt) || /partner|sponsor|press|award|badge|payment|carousel/i.test(tag)) continue
      const src = attribute(tag, 'data-src') || attribute(tag, 'src')
      if (!/\b(?:logo|wordmark)\b/i.test(alt) && !/(?:^|[/_.-])(?:logo|wordmark)(?:[/_.@-]|$)/i.test(src) &&
          !brandLink) continue
      for (const pick of pickSiteIcons(tag.replace(/^<img\b/i, '<img class="logo"'), pageUrl, website)) {
        if (pick.kind === 'header-img' && pick.score >= 300) {
          direct.push({ url: pick.url, source: 'official_header_declaration', automatic: true })
          found++
        }
      }
    }
  }
  for (const pick of picks) {
    // A directory's page title names the listed venue/event, but its masthead
    // still belongs to the directory. Require the mark's own identity or an
    // entity-specific hostname as independent corroboration.
    const altMatches = [...(header ?? '').matchAll(/<img\b[^>]*>/gi)].some(m => {
      const alt = m[0].match(/\balt\s*=\s*["']([^"']+)["']/i)?.[1] ?? ''
      return logoIdentityMatches(name, alt) && pickSiteIcons(m[0], pageUrl, website).some(p => p.url === pick.url)
    })
    const strong = (altMatches || brandedHost) && headerPicks.some(p => p.url === pick.url) && logoIdentityMatches(name, title) && pick.kind === 'header-img' && pick.score >= 300
    direct.push({ url: pick.url, source: `site_${pick.kind}`, automatic: strong })
  }
  const seen = new Set<string>()
  return direct.flatMap(c => officialLogoOriginalUrls(c.url, pageUrl).map((url,index) => ({
      ...c, url, automatic: c.automatic && index === 0 && !transformedLogoRequest(url) && !changedBusiness,
    }))).filter(c => !genericLogoAsset(c.url) && !seen.has(c.url) && seen.add(c.url))
    .sort((a,b) => Number(b.automatic) - Number(a.automatic))
}

/** Explicit conflicting business addresses require review, including namesakes
 * on a formerly correct domain. Shared brands can declare several offices. */
export function officialLogoLocalityConflict(html: string, name: string, locality?: string | null): boolean {
  if (!locality?.trim()) return false
  const aliases: Record<string,string> = { wien:'vienna', munchen:'munich', muenchen:'munich', praha:'prague' }
  const city = (s: string) => aliases[normalized(s)] ?? normalized(s)
  const expected = city(locality), found: string[] = []
  const walk = (node: unknown, depth=0) => {
    if (!node || depth>8) return
    if (Array.isArray(node)) { node.forEach(n=>walk(n,depth+1));return }
    if (typeof node!=='object') return
    const o=node as Record<string,unknown>
    if (typeof o.name==='string' && logoIdentityMatches(name,o.name)) {
      for (const address of [o.address].flat()) {
        if (address && typeof address==='object' && typeof (address as Record<string,unknown>).addressLocality==='string') {
          found.push(city((address as Record<string,string>).addressLocality))
        }
      }
    }
    for (const key of ['@graph','mainEntity','department','subOrganization']) walk(o[key],depth+1)
  }
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { walk(JSON.parse(m[1])) } catch { /* invalid metadata establishes nothing */ }
  }
  return found.length>0 && !found.some(c=>` ${c} `.includes(` ${expected} `)||` ${expected} `.includes(` ${c} `))
}

export async function resolveQualityLogo(
  name: string, website: string | null, rules: readonly PlatformRule[], denied: ReadonlySet<string>,
  provider: (website: string) => Promise<{ outcome: string; logo: LogoBytes | null }>,
  locality?: string | null,
): Promise<LogoResolution> {
  const site = canonicalLogoWebsite(website)
  if (!site) return { candidate: null, reason: 'missing_or_invalid_website', website: site }
  const platform = platformWebsiteClass(site, rules)
  // Hosted builder sites can declare their CUSTOMER's real logo, but must never
  // use a domain-provider result, which would identify the builder.
  if (platform && platform !== 'builder') return { candidate: null, reason: `platform_${platform}`, website: site }
  const secureSite = site.replace(/^http:/, 'https:')
  const page = await fetchLogoResource(secureSite, 700_000, 'text/html') ??
    (secureSite !== site ? await fetchLogoResource(site, 700_000, 'text/html') : null)
  const redirectedClass = page ? platformWebsiteClass(page.url, rules) : null
  const pageOwned = page && (!redirectedClass || redirectedClass === 'builder') && ownWebsite(page.url, site)
  let uncertain: LogoCandidate | null = null
  let localityConflict = false
  if (page && pageOwned && page.contentType === 'text/html') {
    const html = new TextDecoder().decode(page.bytes)
    localityConflict = officialLogoLocalityConflict(html,name,locality)
    for (const pick of officialLogoCandidates(html, name, page.url, site).slice(0, 5)) {
      const img = await fetchLogoResource(pick.url, 2 * 1024 * 1024, 'image/*')
      if (!img || genericLogoAsset(img.url) || !sameSiteOrCdn(img.url, site)) continue
      const inspected = await inspectLogoBytes(img)
      if (!inspected.valid || denied.has(await logoBytesHash(img.bytes))) continue
      const candidate = { ...img, ...inspected, source: pick.source, sourceUrl: pick.url, automatic: pick.automatic && !localityConflict && inspected.reason !== 'pixel_quality_requires_review' }
      if (candidate.automatic) return { candidate, reason: 'verified_official_logo', website: site }
      uncertain ??= candidate
    }
  }
  if (uncertain) return { candidate: uncertain, reason: localityConflict ? 'official_logo_locality_requires_review' : 'unverified_site_icon_or_identity', website: site }
  if (platform || (page && !pageOwned)) return { candidate: null, reason: 'platform_or_cross_site_redirect', website: site }
  const probe = await provider(site)
  if (['unauthorized', 'rate_limited', 'error', 'unconfigured'].includes(probe.outcome)) {
    return { candidate: null, reason: `provider_${probe.outcome}`, website: site, retry: true }
  }
  if (probe.logo) {
    const inspected = await inspectLogoBytes(probe.logo)
    if (inspected.valid && !denied.has(await logoBytesHash(probe.logo.bytes))) {
      return { candidate: { ...probe.logo, ...inspected, source: 'domain_provider', sourceUrl: site, automatic: false }, reason: 'provider_identity_requires_review', website: site }
    }
  }
  return { candidate: null, reason: page ? 'no_qualified_official_logo' : 'official_site_unreachable', website: site }
}

export async function logoBytesHash(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes).buffer)
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
}

// Paths that name Facebook itself, not a page.
const FACEBOOK_RESERVED = new Set(['groups', 'events', 'people', 'pages', 'sharer', 'sharer.php', 'share', 'watch',
  'marketplace', 'login', 'login.php', 'home.php', 'hashtag', 'search', 'p', 'photo', 'photo.php', 'story.php', 'permalink.php'])

/** The page id or vanity name in a stored Facebook page link, or null. */
export function facebookPageId(value: string | null | undefined): string | null {
  if (!value) return null
  try {
    const u = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`)
    if (!/(^|\.)(facebook|fb)\.com$/i.test(u.hostname.replace(/\.$/, ''))) return null
    const id = u.searchParams.get('id')
    if (/^profile\.php$/i.test(u.pathname.split('/')[1] ?? '')) return id && /^\d{5,20}$/.test(id) ? id : null
    const parts = u.pathname.split('/').filter(Boolean)
    // /pages/<Name>/<numeric id> and /pages/category/<Category>/<Name>-<id>
    if (parts[0]?.toLowerCase() === 'pages') {
      const last = parts[parts.length - 1]?.match(/(\d{5,20})$/)?.[1]
      return last ?? null
    }
    const name = parts[0]
    if (!name || FACEBOOK_RESERVED.has(name.toLowerCase())) return null
    return /^[A-Za-z0-9.-]{2,80}$/.test(name) ? name : null
  } catch { return null }
}

/**
 * The profile picture of a Facebook page, from the public picture endpoint
 * (no token; up to 720px). A profile picture is usually the page's own mark,
 * but it can be a photo of people, so it is not automatic here: the worker
 * makes it automatic only when the person detector ran and found nobody.
 */
export async function facebookPageLogo(link: string | null | undefined, denied: ReadonlySet<string>): Promise<LogoCandidate | null> {
  const id = facebookPageId(link)
  if (!id) return null
  const sourceUrl = `https://graph.facebook.com/${encodeURIComponent(id)}/picture?width=720&height=720`
  const img = await fetchLogoResource(sourceUrl, 2 * 1024 * 1024, 'image/*')
  // Facebook answers a page with no picture with its static silhouette.
  if (!img || /static\.xx\.fbcdn\.net|\/rsrc\.php\//.test(img.url)) return null
  const inspected = await inspectLogoBytes(img)
  if (!inspected.valid || denied.has(await logoBytesHash(img.bytes))) return null
  return { ...img, ...inspected, source: 'facebook_page_picture', sourceUrl, automatic: false }
}

/** The handle or DID in a stored Bluesky profile link (or a bare handle), or null. */
export function blueskyHandle(value: string | null | undefined): string | null {
  if (!value) return null
  const v = value.trim().replace(/^@/, '')
  if (/^did:plc:[a-z0-9]{10,64}$/i.test(v)) return v
  if (/^[a-z0-9][a-z0-9.-]{1,252}\.[a-z]{2,}$/i.test(v) && !v.includes('/')) return v.toLowerCase()
  try {
    const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`)
    if (!/(^|\.)bsky\.app$/i.test(u.hostname)) return null
    const parts = u.pathname.split('/').filter(Boolean)
    if (parts[0] !== 'profile' || !parts[1]) return null
    return blueskyHandle(decodeURIComponent(parts[1]))
  } catch { return null }
}

/** The avatar of a Bluesky profile, from the public AppView (no token). Not automatic on its own. */
export async function blueskyAvatarLogo(link: string | null | undefined, denied: ReadonlySet<string>): Promise<LogoCandidate | null> {
  const actor = blueskyHandle(link)
  if (!actor) return null
  try {
    const res = await fetch(`https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(actor)}`,
      { signal: AbortSignal.timeout(7000), headers: { Accept: 'application/json' } })
    if (!res.ok) return null
    const avatar = (await res.json())?.avatar
    if (typeof avatar !== 'string' || !/^https:\/\/cdn\.bsky\.app\//.test(avatar)) return null
    const img = await fetchLogoResource(avatar, 2 * 1024 * 1024, 'image/*')
    if (!img) return null
    const inspected = await inspectLogoBytes(img)
    if (!inspected.valid || denied.has(await logoBytesHash(img.bytes))) return null
    return { ...img, ...inspected, source: 'bluesky_avatar', sourceUrl: avatar, automatic: false }
  } catch { return null }
}

/**
 * A social profile picture stands as the logo on its own only when the person
 * detector ran and saw nobody AND a vision model read it as a brand mark.
 * Profile pictures are often campaign graphics: of the first 10 published from
 * Facebook, 3 were posters or holiday cards and 1 a drawing of a woman.
 */
export function socialAvatarAutomatic(score: number | null, minPersonScore: number, kind: 'logo' | 'other' | null = null): boolean {
  return score !== null && score < minPersonScore && kind === 'logo'
}

// Read when the check runs, not at import: Node tests import this module too.
const envValue = (...names: string[]) =>
  names.map((n) => (globalThis as { Deno?: { env: { get(k: string): string | undefined } } }).Deno?.env.get(n)).find(Boolean) ?? ''
// Measured 2026-12-24: 10/10 on the first Facebook avatars (4 posters, cards or
// drawings rejected); on 15 published official logos it rejected 4, two of them
// photos. llama-3.2-11b-vision called a poster a logo, so it is not used.
const LOGO_VISION_MODEL = '@cf/meta/llama-4-scout-17b-16e-instruct'
const LOGO_VISION_PROMPT = "You are checking whether a social media profile picture can be used as an organization's logo. " +
  'Answer exactly one word: LOGO if the image is a clean brand mark (logo, emblem, monogram or wordmark, at most a short tagline). ' +
  'Answer OTHER if it is a poster or flyer, contains dates or lists or long text, is a holiday, anniversary or campaign graphic, a photo, or a drawing of a person.'

/** Reads a model answer. Anything but a leading LOGO or OTHER is null (unreadable). */
export function parseLogoKind(answer: unknown): 'logo' | 'other' | null {
  const m = String(answer ?? '').trim().match(/^(LOGO|OTHER)\b/i)
  return m ? (m[1].toLowerCase() as 'logo' | 'other') : null
}

/** 'logo' / 'other' from the vision model, or null when it could not run. Null never publishes. */
export async function classifyLogoImage(bytes: Uint8Array, contentType: string): Promise<'logo' | 'other' | null> {
  const VISION_ACCOUNT = envValue('CF_ACCOUNT_ID', 'CLOUDFLARE_ACCOUNT_ID')
  const VISION_TOKEN = envValue('CF_AI_API_TOKEN', 'CLOUDFLARE_API_TOKEN')
  if (!VISION_ACCOUNT || !VISION_TOKEN || !/^image\/(png|jpeg|webp|gif)$/.test(contentType)) return null
  try {
    let bin = ''
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${VISION_ACCOUNT}/ai/run/${LOGO_VISION_MODEL}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${VISION_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [{ role: 'user', content: [
          { type: 'text', text: LOGO_VISION_PROMPT },
          { type: 'image_url', image_url: { url: `data:${contentType};base64,${btoa(bin)}` } },
        ] }],
        max_tokens: 5, temperature: 0,
      }),
      signal: AbortSignal.timeout(30_000),
    })
    if (!res.ok) { console.warn('[logo-vision]', res.status, (await res.text()).slice(0, 200)); return null }
    const data = await res.json()
    return parseLogoKind(data?.result?.response ?? data?.result?.choices?.[0]?.message?.content)
  } catch (err) {
    console.warn('[logo-vision] failed', String(err).slice(0, 200))
    return null
  }
}
