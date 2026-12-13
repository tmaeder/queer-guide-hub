/** Preserve the date range and location evidence needed by event identity matching. */
export function buildEventDedupArgs(n: Record<string, unknown>): Record<string, unknown> | null {
  const loc = (n.location ?? {}) as Record<string, unknown>
  const dates = (n.dates ?? {}) as Record<string, unknown>
  const pick = (...values: unknown[]) => values.find(v => v != null && String(v).trim() !== '') ?? null
  const start = pick(n.start_date, dates.start)
  if (!start) return null
  return {
    p_title: String(pick(n.title, n.name) ?? ''),
    p_start_date: start,
    p_end_date: pick(n.end_date, dates.end),
    p_venue_id: pick(n.venue_id),
    p_venue_name: pick(n.venue_name),
    p_city: pick(loc.city, n.city),
    p_city_id: pick(loc.city_id, n.city_id),
    p_country: pick(loc.country_code, loc.country, n.country_code, n.country),
    p_country_id: pick(loc.country_id, n.country_id),
    p_lat: loc.lat ?? n.latitude ?? null,
    p_lng: loc.lng ?? n.longitude ?? null,
    p_edition: pick(n.edition),
    p_limit: 10,
  }
}
