/**
 * City photo gallery rules, shared by the SPA (src/hooks/useCityPhotos.ts,
 * src/components/home/subway/HomeCityFeature.tsx) and the edge preload for the
 * homepage hero (functions/_lib/homeHeroPreload.ts). The preload is only
 * useful if it requests the photo the page will show, so both sides use these
 * functions rather than their own copies.
 */

export interface CityPhoto {
  url: string;
  attribution: string | null;
  license: string | null;
  alt: string | null;
}

/** One `image_asset_links` row with its embedded asset, as selected below. */
export interface CityPhotoRow {
  sort_order: number;
  image_assets: {
    id: string;
    url: string | null;
    optimized_url: string | null;
    optimization_status: string | null;
    source_ref: string | null;
    attribution: string | null;
    license: string | null;
    alt_text: string | null;
  } | null;
}

/** PostgREST select for the gallery, with the asset embedded. */
export const CITY_PHOTOS_SELECT =
  'sort_order, image_assets!inner(id, url, optimized_url, optimization_status, source_ref, attribution, license, alt_text)';

/**
 * Asset filters the gallery applies, as PostgREST [column, operator, value].
 * The SPA passes them to supabase-js `.filter()`; the edge puts them in the
 * query string as `column=operator.value`. One list, so the two cannot drift.
 */
export const CITY_PHOTOS_FILTERS: ReadonlyArray<readonly [string, string, string]> = [
  ['image_assets.status', 'eq', 'active'],
  ['image_assets.is_flagged', 'eq', 'false'],
  ['image_assets.access_level', 'eq', 'public'],
  ['image_assets.optimization_status', 'in', '(optimized,cdn_optimized)'],
];

/**
 * Every usable photo, one per source photo, in `sort_order`.
 *
 * The scraper stores a Pexels original AND its R2 mirror as two assets with the
 * same `source_ref`, so counting links overstates the gallery (measured
 * 2026-11-18: 39 cities have two links, 5 have two distinct photos). Deduped on
 * `source_ref`, preferring the R2 mirror.
 */
export function dedupeCityPhotos(rows: readonly CityPhotoRow[]): CityPhoto[] {
  const seen = new Map<string, CityPhoto & { mirrored: boolean }>();
  for (const row of rows) {
    const a = row.image_assets;
    const url = a?.optimized_url || a?.url;
    if (!a || !url) continue;
    const key = a.source_ref || a.id;
    const mirrored = a.optimization_status === 'optimized';
    const prev = seen.get(key);
    if (prev && (prev.mirrored || !mirrored)) continue;
    seen.set(key, {
      url,
      attribution: a.attribution,
      license: a.license,
      alt: a.alt_text,
      mirrored,
    });
  }
  return [...seen.values()].map(({ mirrored: _m, ...photo }) => photo);
}

/**
 * Whether the gallery replaces the city's own photo. It does when it holds
 * several distinct photos; a single linked asset is usually the same photo the
 * city row already has.
 */
export function galleryReplacesCityPhoto(
  cityPhotoUrl: string | null | undefined,
  gallery: readonly CityPhoto[],
): boolean {
  return gallery.length > 1 || (!cityPhotoUrl && gallery.length > 0);
}

/** The first photo the homepage hero shows for a city, or null for none. */
export function firstHeroPhotoUrl(
  cityPhotoUrl: string | null | undefined,
  gallery: readonly CityPhoto[],
): string | null {
  if (galleryReplacesCityPhoto(cityPhotoUrl, gallery)) return gallery[0]?.url ?? null;
  return cityPhotoUrl || null;
}
