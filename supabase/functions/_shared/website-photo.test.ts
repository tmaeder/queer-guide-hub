import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { venuePagePhotoUrls } from './website-photo.ts'

const page = 'https://bar.example/en/'

Deno.test('venuePagePhotoUrls: JSON-LD business image first, then the largest page photos', () => {
  const html = `
    <script type="application/ld+json">{"@type":"BarOrPub","name":"Bar","image":["/img/front.jpg",{"url":"https://bar.example/img/room.jpg"}]}</script>
    <script type="application/ld+json">{"@type":"WebSite","image":"/img/not-a-business.jpg"}</script>
    <img src="/img/small.jpg" width="120">
    <img src="/img/hero-800.jpg" srcset="/img/hero-800.jpg 800w, /img/hero-2000.jpg 2000w">
    <img data-src="/img/lazy.jpg" width="1200">
    <img src="data:image/gif;base64,R0lGOD">
    <img src="/img/mark.svg" width="900">
    <img src="/img/hero-2000.jpg">`
  assertEquals(venuePagePhotoUrls(html, page), [
    'https://bar.example/img/front.jpg',
    'https://bar.example/img/room.jpg',
    'https://bar.example/img/hero-2000.jpg',
    'https://bar.example/img/lazy.jpg',
  ])
})

Deno.test('venuePagePhotoUrls: graph nodes, entity-encoded URLs, dedupe and the cap', () => {
  const html = `<script type="application/ld+json">{"@graph":[{"@type":"NightClub","image":"/a.jpg?x=1&amp;y=2"}]}</script>
    <img src="/a.jpg?x=1&amp;y=2"><img src="/b.jpg"><img src="/c.jpg"><img src="/d.jpg"><img src="/e.jpg">`
  assertEquals(venuePagePhotoUrls(html, page, 3), [
    'https://bar.example/a.jpg?x=1&y=2', 'https://bar.example/b.jpg', 'https://bar.example/c.jpg',
  ])
  assertEquals(venuePagePhotoUrls('<script type="application/ld+json">{oops</script><img src="javascript:alert(1)">', page), [])
})
