/**
 * The SPA half of the spots URL switch (functions/_lib/spots.ts). The edge injects
 * <meta name="qg-spots-canonical" content="1"> when SPOTS_CANONICAL is on; there is no
 * second flag. Off (no tag): venues and organisations keep their own URL trees.
 */
export type SpotKind = 'place' | 'organization';

export function isSpotsCanonical(): boolean {
  if (typeof document === 'undefined') return false;
  return document.querySelector('meta[name="qg-spots-canonical"]')?.getAttribute('content') === '1';
}

/** The canonical path of a spot: /spots/:slug when the switch is on, else its own tree. */
export function spotPath(kind: SpotKind, slug: string): string {
  if (isSpotsCanonical()) return `/spots/${slug}`;
  return kind === 'organization' ? `/organizations/${slug}` : `/venues/${slug}`;
}
