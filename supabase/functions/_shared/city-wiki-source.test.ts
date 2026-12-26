import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { resolveCityWikiSource } from './city-wiki-source.ts'

const ARTICLES = {
  Geneva: {
    extract: 'Geneva is the second-most populous city in Switzerland and the most populous in French-speaking Romandy.',
    thumbnail: 'https://upload.wikimedia.org/jet-deau.jpg', lat: 46.2, lon: 6.15,
  },
  'Geneva, Alabama': {
    extract: 'Geneva is a city in and the county seat of Geneva County, Alabama, United States.',
    thumbnail: 'https://upload.wikimedia.org/geneva-al.jpg', lat: 31.033, lon: -85.867,
  },
  'Geneva, Illinois': {
    extract: 'Geneva is a city in and the county seat of Kane County, Illinois, United States.',
    thumbnail: 'https://upload.wikimedia.org/geneva-il.jpg', lat: 41.88, lon: -88.31,
  },
} as Record<string, { extract: string; thumbnail: string; lat: number; lon: number }>
const alabama = { name: 'Geneva', region_name: 'Alabama', countryName: 'United States', latitude: 31.0329, longitude: -85.8644 }

const resolve = (title: string, city: typeof alabama | Record<string, unknown>, articles = ARTICLES) =>
  resolveCityWikiSource({
    title,
    city: city as typeof alabama,
    wantFullText: true,
    fetchSummary: (t) => Promise.resolve(articles[t] ?? null),
    fetchExtract: (t) => Promise.resolve(articles[t]?.extract ?? null),
  })

Deno.test('Geneva, Alabama never receives data of Geneva, Switzerland', async () => {
  const only = { Geneva: ARTICLES.Geneva }
  for (const city of [
    alabama,
    { ...alabama, region_name: null },
    { ...alabama, latitude: null, longitude: null },
    // The row already carries the Swiss coordinates from an earlier run.
    { ...alabama, latitude: 46.2, longitude: 6.15 },
  ]) {
    const r = await resolve('Geneva', city, only)
    assertEquals([r.title, r.summary, r.extract], [null, null, null])
    assertEquals(r.refused.map((x) => x.reason), ['uncorroborated'])
  }
})

Deno.test('Geneva, Alabama gets its own article after the wrong one is refused', async () => {
  const r = await resolve('Geneva', alabama)
  assertEquals(r.title, 'Geneva, Alabama')
  assertEquals(r.summary?.thumbnail, ARTICLES['Geneva, Alabama'].thumbnail)
  assertEquals(r.refused.length, 1)
})

Deno.test('a namesake in the same country is refused by its coordinates', async () => {
  const r = await resolve('Geneva, Illinois', { ...alabama, region_name: null })
  assertEquals(r.title, null)
  assertEquals(r.refused[0].reason, 'coordinates')
})

Deno.test('the right article passes on the first request', async () => {
  const r = await resolve('Geneva', {
    name: 'Geneva', region_name: 'Geneva', countryName: 'Switzerland', latitude: 46.2, longitude: 6.14,
  })
  assertEquals([r.title, r.refused.length], ['Geneva', 0])
})

Deno.test('a country under its other English name still corroborates', async () => {
  const lead = (extract: string) => ({ X: { extract, thumbnail: '', lat: 50, lon: 14 } })
  for (const [countryName, extract] of [
    ['Czechia', 'Brno is a city in the South Moravian Region of the Czech Republic.'],
    ['United Kingdom', 'Leeds is a city in West Yorkshire, England.'],
    ['Türkiye', 'Bodrum is a town in Muğla Province, Turkey.'],
  ]) {
    const r = await resolve('X', { name: 'X', region_name: null, countryName, latitude: 50, longitude: 14 }, lead(extract))
    assertEquals(r.title, 'X')
  }
})

Deno.test('no article at all is not a refusal', async () => {
  const r = await resolve('Nowhere', { ...alabama, name: 'Nowhere' })
  assertEquals([r.title, r.refused.length], [null, 0])
})
