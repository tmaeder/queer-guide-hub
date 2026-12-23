// Quality rubric for gazetteer places (cities, countries). The generic rubric
// rewards description, images, URLs, tags and contacts, which a GeoNames row
// never carries, so every such city scored 20-30 against a minimum of 40 and
// was parked for a person (1,217 rows on 2026-12-23). A place is complete when
// it is named, located and assigned to a country.
export function scorePlaceQuality(data: Record<string, unknown>): number {
  const loc = (data.location ?? {}) as Record<string, unknown>
  const meta = (data.metadata ?? {}) as Record<string, unknown>
  let score = 0
  if (String(data.name ?? '').trim()) score += 30
  if (loc.lat != null && loc.lng != null) score += 30
  if (loc.country_code || loc.country || data.country_id || data.code) score += 30
  if (meta.timezone || meta.population || data.timezone) score += 10
  return score
}
