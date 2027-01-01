import { assertEquals, assertMatch } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { parseSquarespace, normalizeAgendaEvent, type AgendaFeed } from '../_shared/agenda-feeds.ts'
import { parseSquarespaceSource } from './squarespace-source.ts'

const fixture = {
  id: 'synthetic-1', title: 'Game afternoon', startDate: Date.parse('2027-01-13T16:00:00-08:00'),
  endDate: Date.parse('2027-01-13T19:00:00-08:00'), fullUrl: '/events-portland/game',
  excerpt: '', tags: ['All Ages'], categories: [],
  location: {
    addressTitle: 'Community venue', addressLine1: '1 Example Street',
    addressLine2: 'Portland, Oregon, 97206', addressCountry: 'US',
    markerLat: 45.5, markerLng: -122.6,
  },
}
const feed = (slug = 'queer-social-club-portland'): AgendaFeed => ({
  slug, name: 'Calendar', url: 'https://queersocialclub.com/events-portland', adapter: 'squarespace',
  config: { timezone: 'America/Los_Angeles', default_country: 'US', default_city: 'Portland' },
})
const now = Date.parse('2026-12-31T00:00:00Z')
const style = '<STYLE data-test=">">#block-test { --stroke-style: none; } @media screen { #block-test { color: red; } }</STYLE>'

Deno.test('both QSC feeds discard only actual style blocks before normalizing event prose', () => {
  for (const slug of ['queer-social-club-portland', 'queer-social-club-seattle']) {
    for (const field of ['excerpt', 'body']) {
      const raw = { upcoming: [{ ...fixture, [field]: '<p>Join the game.</p>' + style + '<p>Bring a puzzle.</p>' }] }
      const copy = JSON.stringify(raw)
      const [before] = parseSquarespace(raw, feed(slug), now)
      const [after] = parseSquarespaceSource(raw, feed(slug), now)
      assertMatch(before.description!, /--stroke-style/)
      assertEquals(after, { ...before, description: 'Join the game.\nBring a puzzle.' })
      assertEquals(normalizeAgendaEvent(after, feed(slug)), {
        ...normalizeAgendaEvent(before, feed(slug)), description: after.description,
      })
      assertEquals(JSON.stringify(raw), copy)
    }
  }
})

Deno.test('style-only excerpt falls back to body in upcoming, items and included past', () => {
  for (const key of ['upcoming', 'items', 'past']) {
    const f = { ...feed(), config: { ...feed().config, include_past: true } }
    const [after] = parseSquarespaceSource({ [key]: [{ ...fixture, excerpt: style, body: '<p>Body text.</p>' }] }, f, now)
    assertEquals(after.description, 'Body text.')
  }
})

Deno.test('escaped markup and legitimate CSS-like text remain unchanged; unclosed styles are non-visible', () => {
  const examples = '<p>Show &lt;style&gt; and --stroke-style: examples.</p>'
  const [escaped] = parseSquarespaceSource({ upcoming: [{ ...fixture, excerpt: examples }] }, feed(), now)
  assertEquals(escaped.description, 'Show <style> and --stroke-style: examples.')
  const [unclosed] = parseSquarespaceSource({ upcoming: [{ ...fixture, excerpt: '<p>Visible.</p><style>#block-test { --stroke-style: none; }' }] }, feed(), now)
  assertEquals(unclosed.description, 'Visible.')
})

Deno.test('unrelated Squarespace feeds and clean QSC source use original parser behavior', () => {
  for (const slug of ['not-qsc', 'queer-social-club-portland']) {
    const raw = { upcoming: [{ ...fixture, excerpt: slug === 'not-qsc' ? style : '<p>Clean text.</p>' }] }
    assertEquals(parseSquarespaceSource(raw, feed(slug), now), parseSquarespace(raw, feed(slug), now))
  }
})

Deno.test('only Squarespace HTTP ingestion invokes the source wrapper', async () => {
  const handler = await Deno.readTextFile(new URL('./index.ts', import.meta.url))
  assertEquals((handler.match(/parseSquarespaceSource\(/g) ?? []).length, 1)
  assertMatch(handler, /async function fetchSquarespace\(feed: AgendaFeed\): Promise<AgendaEvent\[\]> \{\s*const u = new URL\(feed.url\)\s*u.searchParams.set\('format', 'json'\)\s*return parseSquarespaceSource\(await getJson\(u.toString\(\)\), feed\)\s*\}/)
})
