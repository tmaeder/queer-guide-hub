/**
 * The visitor's IP region, resolved at the edge and handed to the SPA.
 *
 * The IP rung of src/hooks/useIntentLocation.ts asks /api/geo for the
 * visitor's coarse location and then looks up the country and the city in
 * turn: three sequential round trips before the homepage hero knows which city
 * to show (measured ~2.2 s on a throttled phone, 2026-12-19). The edge already
 * knows the location (`request.cf`, which is what /api/geo returns) and, for
 * the homepage, runs the same two lookups to preload the hero photo
 * (functions/_lib/homeHeroPreload.ts). This carries that answer into the page
 * as `<meta name="qg-ip-region">`, so the rung can use it instead of asking
 * again.
 *
 * It is the IP rung's ANSWER, with the same shape and the same rules — not a
 * new source. Every rung above it (session pick, trip, profile) still wins.
 */
export const EDGE_REGION_META = 'qg-ip-region';

export interface EdgeRegionHint {
  cityId: string | null;
  citySlug: string | null;
  cityName: string | null;
  countryCode: string | null;
  countryId: string | null;
  /** True when a city or country was resolved from the IP location. */
  inferred: boolean;
}

const KEYS = ['cityId', 'citySlug', 'cityName', 'countryCode', 'countryId'] as const;

function isHint(value: unknown): value is EdgeRegionHint {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  if (typeof v.inferred !== 'boolean') return false;
  for (const key of KEYS) {
    if (v[key] !== null && typeof v[key] !== 'string') return false;
  }
  // A city always comes with its slug and name; half an identity is no answer.
  if (v.cityId && (!v.citySlug || !v.cityName)) return false;
  return true;
}

export function serializeEdgeRegionHint(hint: EdgeRegionHint): string {
  const out: Record<string, unknown> = {};
  for (const key of KEYS) out[key] = hint[key];
  out.inferred = hint.inferred;
  return JSON.stringify(out);
}

export function parseEdgeRegionHint(content: string | null | undefined): EdgeRegionHint | null {
  if (!content) return null;
  try {
    const parsed: unknown = JSON.parse(content);
    return isHint(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** The hint in this document, or null. */
export function readEdgeRegionHint(): EdgeRegionHint | null {
  if (typeof document === 'undefined') return null;
  const meta = document.querySelector<HTMLMetaElement>(`meta[name="${EDGE_REGION_META}"]`);
  return parseEdgeRegionHint(meta?.content);
}
