import { sitemapLocations } from '../_shared/sitemap-locations.ts'
import * as cheerio from 'npm:cheerio@1.0.0-rc.12'
import { brandFromVendor } from '../_shared/marketplace-pipeline-utils.ts'
import { canonicalIsbn } from '../_shared/marketplace-book-identity.ts'

/** The same merchant-scoped spelling corrections used by the Shopify readers.
 * Configured maker priority is preserved; the seller is never a maker fallback. */
export function readCrawlMakerBrand(configured: string | undefined, extracted: string | null, aliases: unknown): string | null {
  const validAliases = aliases && typeof aliases === 'object' && !Array.isArray(aliases)
    ? aliases as Record<string, unknown> : null
  return brandFromVendor(configured || extracted, null, validAliases) || null
}

/** Read the merchant's explicitly offered full product-gallery images. Product
 * thumbnails, recommendation widgets and video frames are not gallery photos. */
export function readMagentoGalleryImages(html: string, pageUrl: string): string[] {
  const $ = cheerio.load(html)
  const host = new URL(pageUrl).hostname.replace(/^www\./, '')
  const images = new Set<string>()
  $('script[type="text/x-magento-init"]').each((_i, node) => {
    try {
      const config = JSON.parse($(node).text())
      const gallery = config?.['[data-gallery-role=gallery-placeholder]']?.['mage/gallery/gallery']?.data
      if (!Array.isArray(gallery)) return
      for (const image of gallery) {
        if (image?.type !== 'image' || typeof image.full !== 'string') continue
        try {
          const url = new URL(image.full)
          if (url.hostname.replace(/^www\./, '') === host && allowedSitemap(url.href, url.hostname)) images.add(url.href)
        } catch { /* Ignore malformed gallery URLs. */ }
        if (images.size >= 12) break
      }
    } catch { /* Other Magento initializers can contain non-JSON script data. */ }
  })
  return [...images].slice(0, 12)
}

/** Wix appends display transformations to a public media-file URL. Opt in only
 * for merchants whose JSON-LD supplies thumbnails instead of native covers.
 * https://dev.wix.com/docs/overview/site-features-tools/media-manager */
export function readCrawlImageUrl(raw: string, mode?: string): string {
  if (mode !== 'wix_original') return raw
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:' || url.hostname !== 'static.wixstatic.com' ||
        url.port || url.username || url.password || url.search || url.hash) return raw
    const match = url.pathname.match(/^(\/media\/[^/]+\.(?:jpe?g|png|webp|gif|avif))\/v1\/(?:fit|fill|crop)\//i)
    if (match) return `${url.origin}${match[1]}`
  } catch { /* Leave malformed or unrelated media URLs untouched. */ }
  return raw
}

/** Mixed merchant catalogs must not inherit the crawler's original book labels. */
export function readCrawlCategoryLabels(category?: string, subcategory?: string) {
  return {
    category: category?.trim() || 'Other',
    subcategory: subcategory?.trim() || 'Other',
  }
}

/** Read URL locations from sitemap entries, including XML CDATA text. */
export function readSitemapLocations(xml: string, requireProductImages = false): string[] {
  const kind = /<sitemapindex\b/i.test(xml) ? 'sitemap' : 'url'
  if (requireProductImages && kind === 'sitemap') return []
  return [...sitemapLocations(xml, kind, Number.POSITIVE_INFINITY, requireProductImages)]
}

/** Explicitly selected product links from a merchant's public HTML catalog.
 * Ignore document <base> tags and keep discovery on the same HTTPS host. */
export function readCatalogProductLinks(html: string, pageUrl: string, selector: string): string[] {
  if (!selector.trim()) throw new Error('HTML catalog requires a product link selector')
  const page = new URL(pageUrl)
  const host = page.hostname.replace(/^www\./, '')
  const $ = cheerio.load(html)
  const links = new Set<string>()
  $(selector).each((_i, node) => {
    const raw = $(node).attr('href')?.trim()
    if (!raw || raw.startsWith('#')) return
    try {
      const url = new URL(raw, page)
      if (url.hostname.replace(/^www\./, '') !== host) return
      // Reuse the registry's HTTPS, credentials and port checks for every link.
      if (!allowedSitemap(url.href, page.hostname)) return
      url.hash = ''
      links.add(url.href)
    } catch { /* Malformed links are not products. */ }
  })
  return [...links].sort()
}

/** Some storefronts serve .xml.gz files without a Content-Encoding header. */
export async function decodeSitemapBytes(bytes: Uint8Array, maxBytes = 50 * 1024 * 1024): Promise<string> {
  if (bytes.byteLength > maxBytes) throw new Error('Sitemap exceeds size limit')
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return new TextDecoder().decode(bytes)
  const reader = new Blob([bytes.slice()]).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  const decoder = new TextDecoder()
  const parts: string[] = []
  let total = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maxBytes) throw new Error('Expanded sitemap exceeds size limit')
      parts.push(decoder.decode(value, { stream: true }))
    }
    parts.push(decoder.decode())
    return parts.join('')
  } finally {
    await reader.cancel()
  }
}

// These are first-party, operator-maintained snapshots already registered on the
// three Salzgeber merchants. Product URLs are still restricted to shop_domain.
const OWNED_SITEMAPS = new Set([
  'https://img.queer.guide/imports/salzgeber-buch-sitemap.xml',
  'https://img.queer.guide/imports/salzgeber-film-sitemap.xml',
  'https://img.queer.guide/imports/salzgeber-other-sitemap.xml',
])

export function allowedSitemap(raw: string, shopDomain: string): boolean {
  try {
    const url = new URL(raw)
    const hasCredentials = Boolean(url.username) || Boolean(url.password)
    if (hasCredentials || url.protocol !== 'https:' || url.port) return false
    const host = shopDomain.replace(/^www\./, '').toLowerCase()
    if (url.hostname.replace(/^www\./, '') === host) return true
    return host === 'salzgeber.shop' && OWNED_SITEMAPS.has(url.href)
  } catch { return false }
}

/** Exact canonical destination used by configured storefronts for removed items. */
export function readCanonicalPageUrl(html: string, pageUrl: string): string | null {
  const $ = cheerio.load(html)
  const href = $('link[rel~="canonical" i]').first().attr('href')
  if (!href) return null
  try {
    const url = new URL(href, pageUrl)
    return url.protocol === 'https:' ? url.href : null
  } catch { return null }
}

export interface Selectors {
  name?: string
  description?: string
  image?: string
  price?: string
  sku_regex?: string
}

export function readSelectedProduct(html: string, pageUrl: string, selectors: Selectors, currency?: string) {
  const $ = cheerio.load(html)
  const text = (selector?: string) => {
    if (!selector) return ''
    const node = $(selector).first()
    return (node.attr('content') ?? node.text()).replace(/\s+/g, ' ').trim()
  }
  const name = text(selectors.name)
  if (!name) return null
  const rawPrice = text(selectors.price).replace(/[^\d.,-]/g, '')
  // Shops configured here use either 1.234,56 or 1,234.56. The final separator
  // is decimal only when followed by two digits; grouping is removed first.
  const decimal = rawPrice.match(/[.,](\d{2})$/)
  const normalized = decimal
    ? rawPrice.slice(0, decimal.index).replace(/[.,]/g, '') + '.' + decimal[1]
    : rawPrice.replace(/[.,]/g, '')
  const value = normalized ? Number(normalized) : NaN
  const imageNode = selectors.image ? $(selectors.image).first() : null
  const image = imageNode?.attr('src') ?? imageNode?.attr('content')
  let images: string[] = []
  if (image) {
    try {
      const url = new URL(image, pageUrl)
      if (url.protocol === 'https:' || url.protocol === 'http:') images = [url.href]
    } catch { /* missing image remains missing */ }
  }
  const sku = selectors.sku_regex ? new RegExp(selectors.sku_regex).exec($.root().text())?.[1] ?? null : null
  return {
    name, description: text(selectors.description), images,
    price: Number.isFinite(value) && value > 0 ? value : null,
    currency: currency ?? null, inStock: null, availability: null, ...readProductCodes(sku), author: null,
  }
}

/** Facts a PrestaShop product page prints outside its schema.org markup. */
export interface ProductSheet {
  description: string | null
  author: string | null
  editor: string | null
  publisher: string | null
  isbn: string | null
  book_format: string | null
  /** ISO 639-1, only when the page names exactly one known language. */
  book_language: string | null
  director: string | null
}

const LANGUAGES: Record<string, string> = {
  deutsch: 'de', englisch: 'en', 'französisch': 'fr', spanisch: 'es', italienisch: 'it',
  'niederländisch': 'nl', portugiesisch: 'pt', polnisch: 'pl', russisch: 'ru',
}

function bookFormat(raw: string | null): string | null {
  if (!raw) return null
  if (/e-?book|epub|\bpdf\b|kindle/i.test(raw)) return 'Ebook'
  if (/hardcover|gebunden/i.test(raw)) return 'Hardcover'
  if (/paperback|taschenbuch|broschur|broschiert|softcover/i.test(raw)) return 'Paperback'
  return null
}

/** "Mielchen, Stefan;Stehling, Klaus" and "Setz, Wolfram (Hg.)" as readable names. */
function people(raw: string | null): string | null {
  const names = (raw ?? '').split(';')
    .map((name) => name.replace(/\(\s*hg\.?\s*\)/i, '').replace(/\s+/g, ' ').trim())
    .map((name) => {
      const parts = name.split(',').map((part) => part.trim())
      return parts.length === 2 && parts[0] && parts[1] ? `${parts[1]} ${parts[0]}` : name
    })
    .filter(Boolean)
  return names.length ? names.join(', ') : null
}

/**
 * PrestaShop marks only its SHORT description with itemprop="description", and
 * a shop that leaves that field empty (salzgeber.shop, every page) reads as a
 * product without a description. The full text sits in the description tab,
 * the book facts in the data sheet beside it.
 */
function readProductSheet($: cheerio.CheerioAPI): ProductSheet | undefined {
  const text = $('#description .product-description').first().clone()
  const sheet = $('.product-features .data-sheet').first()
  if (!text.length && !sheet.length) return undefined
  text.find('script,style,iframe').remove()
  text.find('br').replaceWith('\n')
  text.find('p,div,li,h1,h2,h3,h4,h5,h6,blockquote,tr').each((_i, node) => {
    $(node).before('\n\n').after('\n\n')
  })
  const description = text.text().replace(/\u00a0/g, ' ').split(/\n[ \t]*\n\s*/)
    .map((block) => block.split('\n').map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n'))
    .filter(Boolean).join('\n\n')

  const facts = new Map<string, string>()
  sheet.find('dt').each((_i, node) => {
    const key = $(node).text().replace(/[\s:-]+/g, '').toLowerCase()
    const value = $(node).next('dd').text().replace(/\s+/g, ' ').trim()
    if (key && value && !facts.has(key)) facts.set(key, value)
  })
  const fact = (key: string) => facts.get(key) ?? null
  return {
    description: description || null,
    author: people(fact('autor')),
    editor: people(fact('herausgeber')),
    publisher: fact('verlag'),
    isbn: canonicalIsbn(fact('isbn13') ?? fact('isbn')),
    book_format: bookFormat(fact('produktform')),
    book_language: LANGUAGES[(fact('produktsprache') ?? '').toLowerCase()] ?? null,
    director: fact('einfilmvon'),
  }
}

/** The listing's book columns. A film's data sheet also names a "Verlag" and a
 * language, so these need evidence that the product is a book. */
export function readBookFacts(sheet: ProductSheet | undefined): { publisher?: string; book_format?: string; book_language?: string } {
  if (!sheet || !(sheet.isbn || sheet.book_format)) return {}
  return {
    ...(sheet.publisher ? { publisher: sheet.publisher } : {}),
    ...(sheet.book_format ? { book_format: sheet.book_format } : {}),
    ...(sheet.book_language ? { book_language: sheet.book_language } : {}),
  }
}

/** Split what a shop calls its article number from the ISBN. "217-135" is a
 * stock number; a field that holds a valid ISBN is one whatever it is called. */
export function readProductCodes(sku: unknown, ...isbnFields: unknown[]): { sku: string | null; isbn: string | null } {
  const own = typeof sku === 'string' || typeof sku === 'number' ? String(sku).trim() || null : null
  const isbn = [...isbnFields, own].map(canonicalIsbn).find(Boolean) ?? null
  return { sku: own, isbn }
}

/** Raised when a page reader learns to read more. Rows staged by an older
 * version are fetched again instead of counting as fresh for three weeks. */
export const READER_VERSION = 3

/** Deterministic storefront schema does not require the shared extract worker.
 * Keep the same nested microdata shape as workers/extract/src/clean.ts. */
export function readStaticSchema(html: string) {
  const $ = cheerio.load(html)
  const jsonLd: Record<string, unknown>[] = []
  $('script[type="application/ld+json"]').each((_i, element) => {
    let parsed: unknown
    try { parsed = JSON.parse($(element).contents().text()) } catch { return }
    const pending = [parsed]
    while (pending.length && jsonLd.length < 100) {
      const item = pending.pop()
      if (Array.isArray(item)) pending.push(...item)
      else if (item && typeof item === 'object') {
        const object = item as Record<string, unknown>
        jsonLd.push(object)
        if (Array.isArray(object['@graph'])) pending.push(...object['@graph'])
      }
    }
  })
  const scope = $('[itemtype*="schema.org/Product" i]').first()
  const microdata: Record<string, unknown> = {}
  let props = 0
  let bytes = 0
  scope.find('[itemprop]').each((_i, element) => {
    if (props >= 30 || bytes >= 4000) return false
    const node = $(element)
    const name = (node.attr('itemprop') ?? '').trim()
    if (!name || node.is('[itemscope]')) return
    const owner = node.parents('[itemscope]').first()
    let nestedName: string | null = null
    if (!owner.is(scope)) {
      nestedName = owner.attr('itemprop')?.trim() || null
      if (!nestedName) return
    }
    const tag = element.tagName?.toLowerCase()
    const urlAttribute = tag === 'link' || tag === 'a' ? 'href'
      : tag === 'img' || tag === 'source' ? 'src' : tag === 'time' ? 'datetime' : null
    const value = (node.attr('content') || (urlAttribute ? node.attr(urlAttribute) : '') || node.text()).replace(/\s+/g, ' ').trim()
    if (!value) return
    props++
    bytes += name.length + value.length
    const target = nestedName ? (microdata[nestedName] ??= {}) as Record<string, unknown> : microdata
    if (target[name] === undefined) target[name] = value
  })
  const sheet = readProductSheet($)
  const metaValue = (name: string) => $(`meta[property="${name}"],meta[name="${name}"]`).first().attr('content')
  return {
    jsonLd,
    microdata: props ? microdata : undefined,
    ...(sheet ? { sheet } : {}),
    meta: {
      title: metaValue('og:title') ?? $('title').first().text(),
      description: metaValue('description') ?? metaValue('og:description'),
      image: metaValue('og:image'),
    },
  }
}

/** Where the next run starts: at the first page this run did not look at, or
 *  after all candidates when it got through them. */
export function cursorAfterRun(cursor: number, candidates: string[], firstUnread?: string): number {
  const at = firstUnread === undefined ? -1 : candidates.indexOf(firstUnread)
  return cursor + (at < 0 ? candidates.length : at)
}
