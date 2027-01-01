import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts'
Deno.test('elementsNear assigns a batch answer back to each venue by distance', async () => {
  const { elementsNear, buildBatchAroundQuery } = await import('./batchQuery.ts')
  const elements = [
    { type: 'node', id: 1, lat: 52.5000, lon: 13.4000, tags: { name: 'A' } }, // at venue 1
    { type: 'node', id: 2, lat: 52.5010, lon: 13.4000, tags: { name: 'B' } }, // ~111 m away: outside 60 m
    { type: 'way', id: 3, center: { lat: 52.5012, lon: 13.4000 }, tags: { name: 'C' } }, // ~133 m centre: inside 60+100
    { type: 'node', id: 4, lat: 48.1, lon: 11.5, tags: { name: 'D' } }, // the other venue in the batch
  ]
  assertEquals(elementsNear(elements, 52.5, 13.4, 60).map((e) => e.id), [1, 3])
  assertEquals(elementsNear(elements, 48.1, 11.5, 60).map((e) => e.id), [4])
  const q = buildBatchAroundQuery([{ lat: 1, lon: 2 }, { lat: 3, lon: 4 }], 60)
  assertEquals(q.match(/around:60,/g)?.length, 8) // 2 points x amenity/tourism/leisure/shop
})
