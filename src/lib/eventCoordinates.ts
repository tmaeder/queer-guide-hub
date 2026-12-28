/**
 * An event without a located address gets its city's midpoint as coordinates
 * (run_event_geo_fill, provenance `derived:city_centroid`). Good enough to put
 * it on a city-level map, wrong as a destination: directions led to downtown
 * although the page printed the street address.
 */
const CITY_CENTROID = 'derived:city_centroid';

interface CoordinateRow {
  latitude?: number | string | null;
  longitude?: number | string | null;
  field_provenance?: unknown;
}

/** True while the stored pair is still the filled-in midpoint, not a later correction. */
export function isCityCentroid(row: CoordinateRow): boolean {
  const provenance = (row.field_provenance ?? {}) as Record<
    string,
    { source?: unknown; value?: unknown } | undefined
  >;
  return (['latitude', 'longitude'] as const).some((field) => {
    const stamp = provenance?.[field];
    if (row[field] == null || stamp?.source !== CITY_CENTROID) return false;
    return stamp.value == null || Math.abs(Number(stamp.value) - Number(row[field])) < 1e-6;
  });
}
