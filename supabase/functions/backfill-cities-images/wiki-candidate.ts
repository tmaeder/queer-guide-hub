// The city's own Wikipedia photo, already captured with the Wikidata identity it came
// from. Used first, and only when that identity is the city's own QID: a photo of the
// right place beats a stock-photo search ranked on caption words.
export function wikipediaCandidate(city: {
  field_provenance: Record<string, unknown> | null
  wikidata_qid: string | null
}) {
  if (!city.wikidata_qid) return null
  const prov = (city.field_provenance?.image_url ?? {}) as Record<string, unknown>
  const pools = [prov.candidates, (prov.previous_provenance as Record<string, unknown> | undefined)?.candidates]
  for (const pool of pools) {
    if (!Array.isArray(pool)) continue
    for (const c of pool as Array<Record<string, unknown>>) {
      const identity = String(c.source_identity ?? '')
      if (c.source !== 'wikipedia' || identity.split(':', 1)[0] !== city.wikidata_qid) continue
      const value = String(c.value ?? '')
      if (!/\/thumb\/.+\/\d+px-/.test(value)) continue
      // An .svg on a city article is a locator map or a coat of arms, not a photo of the place.
      if (/\.svg(\.png)?(\?|$)/i.test(value)) continue
      return {
        url: value.replace(/\?.*$/, '').replace(/\/\d+px-([^/]+)$/, '/1280px-$1'),
        source: 'wikipedia' as const,
        sourceIdentity: identity,
        sourceUrl: String(c.source_url ?? ''),
        caption: identity,
        license: String(c.license ?? 'unknown'),
        width: 1280,
        height: 720,
        sourceRank: 0,
      }
    }
  }
  return null
}

