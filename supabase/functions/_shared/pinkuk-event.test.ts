import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { extractJsonLdEvents } from './jsonld-event.ts'
import { jsonLdToAgenda, normalizeAgendaEvent, type AgendaFeed } from './agenda-feeds.ts'
import { pinkukDetailEvidence, PINKUK_SOURCE } from './pinkuk-event.ts'
import { storedDescription } from './event-gap-core.ts'

const page = 'https://pinkuk.com/events/europe/uk/gloucestershire/cheltenham/cheltenham-pride-2027'
const organizer = 'https://prideinglos.org.uk/cheltenham/'
const title = 'Cheltenham Pride 2027'
// Exact historic truncated input from the saved row. The continuation here is
// synthetic fixture prose, not presented as verified text from the live site.
const preview = "Cheltenham Pride 2027 Pride in Cheltenham takes on Saturday the 17th July 2027. Join us on Saturday for Cheltenham Festival of Pride, a day of celebration, com"
const intro = 'Pride in Cheltenham takes on Saturday the 17th July 2027.'
const full = 'Join us on Saturday for Cheltenham Festival of Pride, a day of celebration, community events and activities for visitors.'
const jsonld = (overrides: Record<string, unknown> = {}) => ({
  '@type': 'Event', name: title, url: page, description: preview,
  startDate: '2027-07-17T11:45', endDate: '2027-07-17T19:00',
  offers: { '@type': 'Offer', availability: 'PreOrder', price: '0', url: organizer },
  ...overrides,
})
const event = { title, start_date: '2027-07-17T00:00:00+00:00', external_id: 'url-' + page, data_source: PINKUK_SOURCE }
const sources = [{ source_slug: PINKUK_SOURCE, source_url: page }]
const feed: AgendaFeed = { slug: 'pinkuk-future-prides', name: 'PinkUK', url: 'https://pinkuk.com/events/future-prides.aspx', adapter: 'jsonld_itemlist', config: { date_only: true } }
const script = (data: unknown) => '<script type="application/ld+json">' + JSON.stringify(data) + '</script>'
const detail = '<link rel="canonical" href="' + page + '">' + script(jsonld()) +
  '<a class="btn weblinkclick" title="go to their website" href="' + organizer + '?utm_source=pinkuk">' + title + '&#39;s website</a>' +
  '<div id="nav-info"><h3>Info</h3>' + intro + '<br><br>' + full + '<br><br>Parade<br>Not the same occurrence.</div>' +
  '<div id="nav-contact">Unrelated contact form</div>'

Deno.test('PinkUK inline teaser is retained as source receipt, not copied to event content or ticket', () => {
  const raw = extractJsonLdEvents(script(jsonld({ url: page.replace('/events/', '/events//events/') })), feed.url)[0]
  const normalized = normalizeAgendaEvent(jsonLdToAgenda(raw, feed), feed)
  assertEquals(normalized.sourceId, 'url-' + page)
  assertEquals(normalized.description, '')
  assertEquals(normalized.website, '')
  assertEquals(normalized.metadata?.pinkuk_preview, preview)
  assertEquals(normalized.metadata?.url, page)
  assertEquals(normalized.urls, [page, feed.url])
  assertEquals(normalized.ticket_url, '')
  assertEquals(normalized.price, undefined)
  assertEquals(normalized.start_date, '2027-07-17')
  assertEquals(normalized.end_date, '2027-07-17')
  assertEquals(normalized.location?.timezone, undefined)
  assertEquals(storedDescription([{ ...sources[0], raw: { description: preview } }]), null)
})

Deno.test('exact PinkUK detail supplies only matching complete opening paragraphs and explicit info URL', () => {
  assertEquals(pinkukDetailEvidence(detail, page, event, sources), {
    sourceUrl: page, description: intro + ' ' + full, website: organizer,
  })
})

Deno.test('PinkUK detail fails closed on changed date, different branch, generic site, multiple events', () => {
  for (const html of [
    detail.replace(page, 'https://pinkuk.com/events/other'),
    detail.replace('2027-07-17T11:45', '2027-07-18T11:45'),
    detail.replace('id="nav-info"', 'id="generic"'),
    detail + script(jsonld({ name: 'Another event' })),
  ]) assertEquals(pinkukDetailEvidence(html, page, event, sources), null)
  assertEquals(pinkukDetailEvidence(detail, page, { ...event, external_id: 'different' }, sources), null)
  assertEquals(pinkukDetailEvidence(detail, page, event, []), null)
  assertEquals(pinkukDetailEvidence(detail.replace(intro, 'Generic opening copy unrelated to the event.'), page, event, sources)?.description, undefined)
  assertEquals(pinkukDetailEvidence(detail.replace('weblinkclick', 'generic'), page, event, sources)?.website, undefined)
})

Deno.test('other feed descriptions, ticket handling and exact time remain as before', () => {
  const raw = extractJsonLdEvents(script(jsonld({ startDate: '2027-07-17T13:00:00+01:00' })), page)[0]
  const normal = normalizeAgendaEvent(jsonLdToAgenda(raw, { ...feed, slug: 'another-feed', config: {} }), { ...feed, slug: 'another-feed', config: {} })
  assertEquals(normal.description, preview)
  assertEquals(normal.ticket_url, undefined)
  assertEquals(normal.start_date, '2027-07-17T13:00:00+01:00')
})
