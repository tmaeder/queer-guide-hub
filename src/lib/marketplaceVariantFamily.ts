/**
 * Product families on maker and merchant pages.
 *
 * Shopify feeds import every size/colour as its own listing ("Union Suit -
 * H. Grey / XL", "Union Suit - H. Grey / M", …), so a maker page could open on
 * a dozen cards for one garment. The data says which listings are one product:
 * a Shopify variant URL is `<shop>/…/products/<handle>?variant=<id>`, and every
 * variant of a product shares the shop + path. Only that signal groups; a
 * listing without it (most non-Shopify sources) stays its own card, so nothing
 * is grouped on a title guess.
 */
export interface VariantSource {
  id: string;
  source_entity_id?: string | null;
  external_url?: string | null;
}

export function variantFamilyKey(listing: VariantSource): string | null {
  for (const raw of [listing.source_entity_id, listing.external_url]) {
    if (!raw) continue;
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      continue;
    }
    if (!url.searchParams.has('variant') || !/\/products\/[^/]+\/?$/.test(url.pathname)) continue;
    return `${url.hostname.toLowerCase()}${url.pathname.replace(/\/$/, '').toLowerCase()}`;
  }
  return null;
}

export interface VariantFamily<T> {
  /** The first listing of the family in the order the page sorted them. */
  listing: T;
  /** Listings of this family among those loaded so far (≥1). */
  count: number;
}

/** Collapse loaded listings into families, keeping first-occurrence order. */
export function groupVariantFamilies<T extends VariantSource>(listings: T[]): VariantFamily<T>[] {
  const out: VariantFamily<T>[] = [];
  const byKey = new Map<string, VariantFamily<T>>();
  for (const listing of listings) {
    const key = variantFamilyKey(listing);
    const existing = key ? byKey.get(key) : undefined;
    if (existing) {
      existing.count += 1;
      continue;
    }
    const family = { listing, count: 1 };
    if (key) byKey.set(key, family);
    out.push(family);
  }
  return out;
}
