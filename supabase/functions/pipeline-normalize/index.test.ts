import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts'

// Importing index.ts starts Deno.serve; stub it so the module only loads.
const descriptor = Object.getOwnPropertyDescriptor(Deno, 'serve')!
Object.defineProperty(Deno, 'serve', { configurable: true, value: () => ({}) })
let normalizeItem: (raw: Record<string, unknown>, type: string) => Record<string, unknown>
try {
  ;({ normalizeItem } = await import('./index.ts'))
} finally {
  Object.defineProperty(Deno, 'serve', descriptor)
}

Deno.test('passes structured street parts through from the location block', () => {
  const n = normalizeItem({
    name: 'Bar',
    location: {
      lat: 47.38, lng: 8.53, address: '1 Konradstrasse', city: 'Zürich',
      street: 'Konradstrasse', house_number: '1', address_extra: 'Unit 4',
    },
  }, 'venue')
  const loc = n.location as Record<string, unknown>
  assertEquals(loc.street, 'Konradstrasse')
  assertEquals(loc.house_number, '1')
  assertEquals(loc.address_extra, 'Unit 4')
})

Deno.test('never reads a top-level street line as a street name', () => {
  // refuge-restrooms-style rows carry the whole line in `street`.
  const n = normalizeItem({ name: 'Toilet', lat: 1, lng: 2, address: '123 Main St', street: '123 Main St' }, 'venue')
  const loc = n.location as Record<string, unknown>
  assertEquals(loc.street, null)
  assertEquals(loc.house_number, null)
})

Deno.test('drops a number or supplement that has no street', () => {
  const n = normalizeItem({ name: 'Bar', location: { lat: 1, lng: 2, house_number: '5', address_extra: 'Floor 2' } }, 'venue')
  const loc = n.location as Record<string, unknown>
  assertEquals(loc.street, null)
  assertEquals(loc.house_number, null)
  assertEquals(loc.address_extra, null)
})

Deno.test('the page an item was found on is provenance, not its website', () => {
  const listing = 'https://www.misterbandb.com/rooms/i4304238-hotel'
  const n = normalizeItem({ name: "Billy's Resort", url: listing }, 'venue')
  assertEquals((n.contacts as Record<string, unknown> | undefined)?.website ?? null, null)
  assertEquals(n.urls, [listing])

  const own = normalizeItem({ name: 'Bar', url: listing, website: 'https://bar.example/' }, 'venue')
  assertEquals((own.contacts as Record<string, unknown>).website, 'https://bar.example/')
})
