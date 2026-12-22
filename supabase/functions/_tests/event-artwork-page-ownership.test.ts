import assert from 'node:assert/strict'
import { imageCandidates, socialEventImage, sourceArtwork } from '../_shared/event-gap-core.ts'
const event = { id: 'event', title: 'Queer Arts Night', start_date: '2026-11-03T19:00:00Z' }
const page = 'https://arts.example.org/show'
const poster = 'https://posters.example.org/event-123.jpg'
const html = (node: Record<string, unknown>, extra = '') => '<script type="application/ld+json">' + JSON.stringify(node) + '</script>' + extra
const source = { '@type': 'Event', name: event.title, startDate: event.start_date, image: poster }
Deno.test('event artwork requires a named dated Event, excluding generic social metadata', () => {
  for (const tag of ['og:image', 'twitter:image', 'og:image:secure_url']) {
    assert.deepEqual(imageCandidates(`<meta property="${tag}" content="${poster}">`, event, page), [])
  }
  assert.deepEqual(imageCandidates(html(source, '<meta property="og:image" content="https://posters.example.org/logo.jpg">'), event, page), [poster])
  assert.deepEqual(imageCandidates(html({ ...source, image: { url: '/event-poster.jpg' } }), event, page), ['https://arts.example.org/event-poster.jpg'])
  assert.deepEqual(imageCandidates(html({ ...source, name: 'Different event' }), event, page), [])
  for (const startDate of ['', 'invalid', '2026-11-03not-a-date', '2026-02-30', '2027-11-03T19:00:00Z']) {
    assert.deepEqual(imageCandidates(html({ ...source, startDate }), event, page), [])
  }
  assert.deepEqual(imageCandidates(html(source), { ...event, start_date: '' }, page), [])
})
Deno.test('event artwork excludes known stock and city-cover namespaces even inside Event metadata', () => {
  for (const image of ['https://images.pexels.com/photos/123/photo.jpeg', 'https://images.unsplash.com/photo-123', 'https://www.gayout.com/uploads/cities/berlin/cover.jpg', 'https://www.gayout.com/uploads/mega-events/night/pexels_123.jpg']) {
    assert.deepEqual(imageCandidates(html({ ...source, image }), event, page), [])
  }
})
Deno.test('registered event-owned feed posters stay available without HTML or inference', () => {
  assert.deepEqual(sourceArtwork([{ source_slug: 'agendaq', source_url: 'https://www.agendaq.fr/fr/agenda/arts', raw: { assets: [['poster', '/assets/events/arts/original.png', 'image/png', 1200, 800]] } }]), [{ url: 'https://data.agendaq.fr/assets/events/arts/original.png', source_url: 'https://www.agendaq.fr/fr/agenda/arts' }])
})
Deno.test('event page share image needs a title naming the event and a picture that is not the site card', () => {
  const og = (title: string, image: string) => `<meta property="og:title" content="${title}"><meta content="${image}" property="og:image">`
  const tour = { id: 't', title: 'HE Travel: Puglia Villa – Gay Travel Italy Bike Tour', start_date: '2027-05-08' }
  const card = 'https://hetravel.com/wp-content/uploads/2014/02/800x545-PV-Puglia-Cycling-Group-of-Cyclists.jpg'
  const tourPage = 'https://hetravel.com/tour/gay-travel-gay-italy-bike-tour-puglia'
  assert.equal(socialEventImage(og('Puglia Villa – Gay Travel Italy Bike Tour', card), tour, tourPage, null), card)
  assert.equal(socialEventImage(og('Puglia Villa – Gay Travel Italy Bike Tour', card), tour, tourPage, 'https://hetravel.com/home.jpg'), card)
  // Homepage unreadable: unknown whether this is the site-wide card.
  assert.equal(socialEventImage(og('Puglia Villa – Gay Travel Italy Bike Tour', card), tour, tourPage, undefined), null)
  // Lab.oratory names the night in og:title but shares its site-wide card.
  const night = { id: 'n', title: 'Naked Dance Party', start_date: '2026-12-26' }
  const labCard = 'https://www.lab-oratory.de/img/lab.oratory-og.jpg'
  assert.equal(socialEventImage(og('Naked Dance Party, Sat 26.12.2026 22:00 | Lab.oratory', labCard), night, 'https://www.lab-oratory.de/naked-dance-party', labCard), null)
  assert.equal(socialEventImage(og('Naked Dance Party, Sat 26.12.2026 22:00 | Lab.oratory', '/img/night.jpg'), night, 'https://www.lab-oratory.de/naked-dance-party', labCard), 'https://www.lab-oratory.de/img/night.jpg')
  // A generic page title ("Tickets") or a different event does not identify it.
  assert.equal(socialEventImage(og('Tickets', 'https://arosagayskiweek.com/wp-content/uploads/PassEventGold2026.webp'), { id: 'p', title: 'Pool Party – Presented by ·ES·' }, 'https://ski.lgbt/reservation/pool-party', null), null)
  assert.equal(socialEventImage(og('Gay Wanderurlaub Portugal: Gruppenreise Rota Vicentina', 'https://static.wixstatic.com/a.jpg'), { id: 'k', title: 'Kerle.reisen: Wild Portugal' }, 'https://www.kerle.reisen/x', null), null)
  // Only shared noise words ("gay party night") is not a match.
  assert.equal(socialEventImage(og('Gay Party Night | Club', 'https://club.example/a.jpg'), { id: 'g', title: 'Gay Party Night' }, 'https://club.example/e', null), null)
  assert.equal(socialEventImage(og('Puglia Villa Italy Bike', 'https://images.unsplash.com/photo-1'), tour, tourPage, null), null)
})
