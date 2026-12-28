import { readProductCodes, type ProductSheet } from './crawl-support.ts'

/** One product, already read out of a page by a strategy reader. */
export interface ProductRead {
  name: string
  description: string
  images: string[]
  price: number | null
  currency: string | null
  inStock: boolean | null
  /** schema.org availability as a listing state. preorder/backorder are orderable
   *  but not on the shelf, so inStock stays null for them rather than false. */
  availability: Availability | null
  /** The shop's own article number. Never an ISBN substitute. */
  sku: string | null
  isbn: string | null
  author: string | null
  sheet?: ProductSheet
}

/** Case-insensitive property read. Wix emits non-standard capitalised schema.org keys
 *  ("Offers", "Availability"), so an exact-key lookup silently loses the price. */
function ci(obj: Record<string, unknown> | undefined, ...names: string[]): unknown {
  if (!obj) return undefined
  const map = new Map(Object.keys(obj).map(k => [k.toLowerCase(), k]))
  for (const n of names) {
    const k = map.get(n.toLowerCase())
    if (k !== undefined && obj[k] !== undefined && obj[k] !== null) return obj[k]
  }
  return undefined
}

function asObj(v: unknown): Record<string, unknown> | undefined {
  if (Array.isArray(v)) return asObj(v[0])
  return v && typeof v === 'object' ? v as Record<string, unknown> : undefined
}

export function str(v: unknown): string | null {
  if (typeof v === 'string') return v.trim() || null
  if (typeof v === 'number') return String(v)
  return null
}

function num(v: unknown): number | null {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v : ''
  // Strip currency symbols/spaces but keep the decimal separator.
  const cleaned = s.replace(/[^\d.,-]/g, '').replace(/,(\d{2})$/, '.$1').replace(/,/g, '')
  const n = Number(cleaned)
  return Number.isFinite(n) && n > 0 ? n : null
}

/** Absolutise protocol-relative and root-relative image URLs — queerbooks serves
 *  `//queerbooks.b-cdn.net/...`, which is not a fetchable URL for the image mirror. */
function absUrl(raw: unknown, pageUrl: string): string | null {
  const s = str(raw)
  if (!s) return null
  try { return new URL(s, pageUrl).toString() } catch { return null }
}

function imagesFrom(v: unknown, pageUrl: string): string[] {
  const arr = Array.isArray(v) ? v : [v]
  const out: string[] = []
  for (const x of arr) {
    const u = typeof x === 'object' && x
      ? absUrl(ci(x as Record<string, unknown>, 'contentUrl', 'url'), pageUrl)
      : absUrl(x, pageUrl)
    if (u && !out.includes(u)) out.push(u)
  }
  return out
}

export type Availability = 'in_stock' | 'out_of_stock' | 'discontinued' | 'preorder' | 'backorder'

export function readAvailability(v: unknown): Availability | null {
  const s = str(v)
  if (!s) return null
  if (/PreOrder|PreSale/i.test(s)) return 'preorder'
  if (/BackOrder/i.test(s)) return 'backorder'
  if (/Discontinued/i.test(s)) return 'discontinued'
  if (/OutOfStock|SoldOut/i.test(s)) return 'out_of_stock'
  if (/InStock|in_stock|LimitedAvailability|OnlineOnly|InStoreOnly|\bavailable\b/i.test(s)) return 'in_stock'
  return null
}

function availabilityToStock(a: Availability | null): boolean | null {
  if (a === 'in_stock') return true
  if (a === 'out_of_stock' || a === 'discontinued') return false
  return null
}

export type Extracted = { jsonLd?: Array<Record<string, unknown>>; microdata?: Record<string, unknown>; sheet?: ProductSheet; meta: { title?: string; description?: string; image?: string } }

function readJsonLd(ex: Extracted, pageUrl: string): ProductRead | null {
  const prod = (ex.jsonLd ?? []).find(o => {
    const t = o['@type']
    const types = Array.isArray(t) ? t : [t]
    return types.some(x => typeof x === 'string' && /product/i.test(x))
  })
  if (!prod) return null
  const offer = asObj(ci(prod, 'offers'))
  return {
    name: str(ci(prod, 'name')) ?? str(ex.meta.title) ?? '',
    description: str(ci(prod, 'description')) ?? str(ex.meta.description) ?? '',
    images: imagesFrom(ci(prod, 'image'), pageUrl).length
      ? imagesFrom(ci(prod, 'image'), pageUrl)
      : imagesFrom(ex.meta.image, pageUrl),
    price: num(ci(offer, 'price', 'lowPrice')),
    currency: str(ci(offer, 'priceCurrency')),
    inStock: availabilityToStock(readAvailability(ci(offer, 'availability'))),
    availability: readAvailability(ci(offer, 'availability')),
    ...readProductCodes(ci(prod, 'sku'), ci(prod, 'isbn'), ci(prod, 'gtin13')),
    author: str(ci(asObj(ci(prod, 'author', 'brand')), 'name')) ?? str(ci(prod, 'author', 'brand')),
  }
}

function readMicrodata(ex: Extracted, pageUrl: string): ProductRead | null {
  const md = ex.microdata
  if (!md) return null
  const offer = asObj(ci(md, 'offers'))
  // nopCommerce ships no itemprop="name" — the title exists only in <title>/og:title.
  const name = str(ci(md, 'name')) ?? str(ex.meta.title) ?? ''
  const imgs = imagesFrom(ci(md, 'image'), pageUrl)
  return {
    name,
    // The description tab first: itemprop="description" is only the teaser, and
    // is empty on every salzgeber.shop page.
    description: ex.sheet?.description ?? str(ci(md, 'description')) ?? str(ex.meta.description) ?? '',
    images: imgs.length ? imgs : imagesFrom(ex.meta.image, pageUrl),
    price: num(ci(offer, 'price')),
    currency: str(ci(offer, 'priceCurrency')),
    inStock: availabilityToStock(readAvailability(ci(offer, 'availability'))),
    availability: readAvailability(ci(offer, 'availability')),
    ...readProductCodes(ci(md, 'sku'), ex.sheet?.isbn, ci(md, 'isbn'), ci(md, 'gtin13')),
    author: ex.sheet?.author ?? null,
    sheet: ex.sheet,
  }
}

export const READERS: Record<string, (ex: Extracted, pageUrl: string) => ProductRead | null> = {
  jsonld: readJsonLd,
  microdata: readMicrodata,
}
