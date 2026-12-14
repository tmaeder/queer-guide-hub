import { hasFoursquareDiscoveryEvidence } from '../_shared/foursquare-discovery-filter.ts'

/** Only provider POI fields count; query terms and ranking are not evidence. */
export function hasTomTomDiscoveryEvidence(data: Record<string, unknown>): boolean {
  const poi = (data.poi ?? {}) as Record<string, unknown>
  const classifications = (poi.classifications ?? []) as Array<{ names?: Array<{ name?: string }> }>
  return hasFoursquareDiscoveryEvidence({
    name: poi.name,
    website: poi.url,
    categories: poi.categories,
    fsq_category_labels: classifications.flatMap(c => (c.names ?? []).map(n => n.name)),
  })
}

export function filterTomTomDiscoveries<T extends { sourceId: string; data: Record<string, unknown> }>(
  items: T[], existing: ReadonlySet<string>,
): T[] {
  return items.filter(item => existing.has(item.sourceId) || hasTomTomDiscoveryEvidence(item.data))
}
