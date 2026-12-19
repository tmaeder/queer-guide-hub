/** Typesense highlight markers (see workers/search-proxy/src/typesense.ts). */
export const HL_START = '\u0001';
export const HL_END = '\u0002';

/** Plain text of a highlighted string, for aria-labels and alt text. */
export function stripHighlight(text?: string | null): string {
  return (text ?? '').replaceAll(HL_START, '').replaceAll(HL_END, '');
}

/** Map feature id for a search hit; ResultsMapView builds stations with it. */
export function searchPointId(result: { type: string; objectID: string }): string {
  return `${result.type}-${result.objectID}`;
}

/** Radius (km) that covers a ~640px-wide map at this zoom (Web Mercator), clamped 1–500. */
export function radiusForZoom(lat: number, zoom: number, widthPx = 640): number {
  const metresPerPx = (40075016 * Math.cos((lat * Math.PI) / 180)) / (256 * 2 ** zoom);
  return Math.min(500, Math.max(1, Math.round((metresPerPx * widthPx) / 2 / 1000)));
}
