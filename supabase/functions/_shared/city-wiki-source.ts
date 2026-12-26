// Fetches the Wikipedia article a city's facts may come from, and refuses one about another place.
//
// `city-factual-backfill` fetched the cached title and used description, picture and coordinates
// unchecked. A cached title is only as good as the lookup that wrote it: Geneva, Alabama held the
// title "Geneva" and received the text and coordinates of Geneva, Switzerland. Both checks are
// needed. The lead says which country or region the article is about; the article's coordinates
// catch a namesake in the same country (Geneva, Illinois).

import { cityCoordVerdict } from './city-class-guard.ts'
import { cityWikiVerdict, regionQualifiedTitle, type CityIdentity } from './city-wiki-guard.ts'

export interface WikiSummary {
  extract?: string
  thumbnail?: string
  lat?: number
  lon?: number
}

export interface CityWikiSource<S extends WikiSummary> {
  /** The article that passed, or null: then nothing may be taken from Wikipedia. */
  title: string | null
  summary: S | null
  extract: string | null
  /** Every article that was fetched and refused, for the run report. */
  refused: { title: string; reason: string; detail?: string }[]
}

export async function resolveCityWikiSource<S extends WikiSummary>(input: {
  title: string
  city: CityIdentity & { latitude: number | null; longitude: number | null }
  /** The long text is a second request, made only when the row needs one. */
  wantFullText: boolean
  fetchSummary: (title: string) => Promise<S | null>
  fetchExtract: (title: string) => Promise<string | null>
}): Promise<CityWikiSource<S>> {
  const { city } = input
  const refused: CityWikiSource<S>['refused'] = []
  const qualified = regionQualifiedTitle(city)
  const titles = [input.title, ...(qualified && qualified !== input.title ? [qualified] : [])]
  for (const title of titles) {
    const summary = await input.fetchSummary(title)
    const full = input.wantFullText ? await input.fetchExtract(title) : null
    const extract = full ?? summary?.extract ?? null
    if (!summary && !extract) continue
    const verdict = cityWikiVerdict(extract, city)
    if (!verdict.adopt) {
      refused.push({ title, reason: verdict.reason, detail: verdict.detail })
      continue
    }
    const geo = cityCoordVerdict(city.latitude, city.longitude, summary?.lat ?? null, summary?.lon ?? null)
    if (geo.verdict === 'disagree') {
      refused.push({ title, reason: 'coordinates', detail: `${geo.distanceKm} km away` })
      continue
    }
    return { title, summary, extract, refused }
  }
  return { title: null, summary: null, extract: null, refused }
}
