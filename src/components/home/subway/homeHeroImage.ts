/**
 * The photo the homepage city hero (HomeCityFeature) opens on, shared with the
 * edge middleware that preloads it (functions/_lib/homeHeroPreload.ts).
 *
 * The hero is the homepage's LCP element. Lighthouse mobile (2026-12-19) put
 * 2.1 s of a 5.3 s LCP in "resource load delay": the photo was only requested
 * after the JS graph, the region ladder, the city query and the gallery query
 * had all run. A `<link rel="preload" imagesrcset imagesizes>` only removes that
 * delay when the browser picks the SAME candidate for the later `<img>`, so the
 * sizes, the widths and the choice of photo live here and both sides read them.
 *
 * No React and no Supabase client: functions/ imports this file directly.
 */
import { resolveEntityImage } from '../../../lib/images/resolveEntityImage';

export const HOME_HERO_SIZES = '(min-width: 1600px) 800px, (min-width: 1024px) 51vw, 92vw';

/** Candidate widths for the Cloudflare srcset (the `cover` role's set). */
export const HOME_HERO_WIDTHS = [320, 480, 640, 800, 1200];

/** The PostgREST select useCityPhotos runs on `image_asset_links`. */
export const CITY_PHOTO_SELECT =
  'sort_order, image_assets!inner(id, url, optimized_url, optimization_status, source_ref, attribution, license, alt_text)';

export interface CityPhoto {
  url: string;
  attribution: string | null;
  license: string | null;
  alt: string | null;
}

export interface CityPhotoRow {
  sort_order?: number | null;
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

/**
 * Every usable photo linked to a city, one per source photo.
 *
 * The scraper stores a Pexels original AND its R2 mirror as two assets with the
 * same `source_ref`, so counting links overstates the gallery (measured
 * 2026-11-18: 39 cities have two links, 5 have two distinct photos). Deduped on
 * `source_ref`, preferring the R2 mirror. Rows must arrive in `sort_order`.
 */
export function dedupeCityPhotos(rows: CityPhotoRow[]): CityPhoto[] {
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

export interface HomeHeroSlide {
  url: string;
  alt: string;
  attribution?: string | null;
  license?: string | null;
}

export interface HomeHeroCity {
  image_url?: string | null;
  curated_image_url?: string | null;
  image_flagged?: boolean | null;
  image_metadata?: unknown;
}

/**
 * The hero's slides. The gallery only replaces the city's own photo when it
 * holds several distinct ones; a single linked asset is usually the same photo
 * the city row already has.
 */
export function homeHeroSlides(
  city: HomeHeroCity | null | undefined,
  gallery: CityPhoto[],
): HomeHeroSlide[] {
  const photo = resolveEntityImage('city', city ?? null);
  const metadata = photo.metadata as
    { attribution?: string; photographer?: string; license?: string } | null | undefined;
  if (gallery.length > 1 || (!photo.url && gallery.length > 0)) {
    return gallery.map((g) => ({
      url: g.url,
      alt: g.alt ?? '',
      attribution: g.attribution,
      license: g.license,
    }));
  }
  return photo.url
    ? [
        {
          url: photo.url,
          alt: '',
          attribution: metadata?.attribution || metadata?.photographer,
          license: metadata?.license,
        },
      ]
    : [];
}
