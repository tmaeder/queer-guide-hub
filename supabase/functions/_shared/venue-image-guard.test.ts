/**
 * Commons fixtures are real files returned by a 150 m geosearch around the
 * Stonewall Inn on 2026-11-30. Website fixtures follow real og:image shapes.
 */
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import {
  showsVenuePeople,
  venueImageVerdict,
  venueIneligible,
  type VenueImageCandidate,
  type VenueRow,
} from './venue-image-guard.ts'

const stonewall: VenueRow = {
  name: 'Stonewall Inn',
  category: 'bar',
  website: 'https://thestonewallinnnyc.com',
  safety_gated: false,
  latitude: 40.73382,
  longitude: -74.00214,
}

const commons = (over: Partial<VenueImageCandidate> = {}): VenueImageCandidate => ({
  url: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Stonewall_Inn.jpg',
  source: 'wikimedia',
  sourceRef: 'File:Stonewall Inn, West Village (6445657017).jpg',
  text: '',
  license: 'CC BY-SA 2.0',
  attribution: 'Lori Fitzgerald',
  width: 1600,
  height: 1063,
  latitude: 40.733874,
  longitude: -74.002082,
  ...over,
})

const site = (over: Partial<VenueImageCandidate> = {}): VenueImageCandidate => ({
  url: 'https://thestonewallinnnyc.com/wp-content/uploads/2023/05/bar-front.jpg',
  source: 'venue_website',
  sourceRef: 'https://thestonewallinnnyc.com/',
  text: 'The Stonewall Inn',
  license: 'Venue website',
  attribution: 'thestonewallinnnyc.com',
  width: 1200,
  height: 630,
  ...over,
})

Deno.test('a geotagged Commons photo naming the venue goes to review', () => {
  assertEquals(venueImageVerdict(stonewall, commons()).decision, 'review')
})

Deno.test('a nearby Commons photo that does not name the venue is refused', () => {
  const v = venueImageVerdict(stonewall, commons({ sourceRef: 'File:Stars along the fence at Christopher Park 1.jpg', width: 4608, height: 3456 }))
  assertEquals(v, { decision: 'refuse', why: 'no_corroboration' })
})

Deno.test('a Commons photo more than 150 m away is refused', () => {
  const v = venueImageVerdict(stonewall, commons({ latitude: 40.7360, longitude: -74.0021 }))
  assertEquals(v.decision, 'refuse')
  assertEquals(v.why.startsWith('too_far:'), true)
})

Deno.test('a Commons photo with no geotag is refused', () => {
  assertEquals(venueImageVerdict(stonewall, commons({ latitude: null, longitude: null })).why, 'no_geotag')
})

Deno.test('a portrait photo is refused for a 16:10 card', () => {
  assertEquals(venueImageVerdict(stonewall, commons({ width: 1063, height: 1600 })).why, 'not_landscape:1063x1600')
})

Deno.test('people refuse, even crowds; the venue name does not', () => {
  assertEquals(venueImageVerdict(stonewall, commons({ text: 'Crowd outside during Pride weekend' })).why, 'people')
  assertEquals(showsVenuePeople("The Queen's Head pub frontage", "The Queen's Head"), false)
  assertEquals(showsVenuePeople("Queens dancing at The Queen's Head", "The Queen's Head"), true)
})

Deno.test('a named real person is refused', () => {
  assertEquals(venueImageVerdict(stonewall, commons({ depictsNamedPerson: true })).why, 'depicts_named_person')
})

Deno.test('cruising areas, toilets and high-risk venues never get a photo', () => {
  assertEquals(venueIneligible({ ...stonewall, category: 'cruising' }), 'excluded_category:cruising')
  assertEquals(venueIneligible({ ...stonewall, category: 'toilet' }), 'excluded_category:toilet')
  assertEquals(venueIneligible({ ...stonewall, safety_gated: true }), 'safety_gated')
  assertEquals(venueImageVerdict({ ...stonewall, category: 'cruising' }, commons()).decision, 'refuse')
})

Deno.test('a non-free Commons licence is refused', () => {
  assertEquals(venueImageVerdict(stonewall, commons({ license: 'Fair use' })).why, 'licence:Fair use')
})

Deno.test("the venue's own og:image goes to review", () => {
  assertEquals(venueImageVerdict(stonewall, site()).decision, 'review')
})

Deno.test('an og:image on a site-builder CDN is the venue\'s own', () => {
  assertEquals(venueImageVerdict(stonewall, site({ url: 'https://static.wixstatic.com/media/abc_mv2.jpg' })).decision, 'review')
})

Deno.test('an og:image from another domain is refused', () => {
  assertEquals(venueImageVerdict(stonewall, site({ url: 'https://images.example-aggregator.com/stonewall.jpg' })).why, 'off_site')
})

Deno.test('logos and square images from a website are refused', () => {
  assertEquals(venueImageVerdict(stonewall, site({ url: 'https://thestonewallinnnyc.com/img/logo-white.png' })).why, 'not_photographic')
  assertEquals(venueImageVerdict(stonewall, site({ url: 'https://thestonewallinnnyc.com/img/default-og.jpg' })).why, 'looks_like_logo')
  assertEquals(venueImageVerdict(stonewall, site({ url: 'https://thestonewallinnnyc.com/img/favicon.png' })).why, 'looks_like_logo')
  assertEquals(venueImageVerdict(stonewall, site({ width: 1000, height: 1000 })).why, 'not_landscape:1000x1000')
  assertEquals(venueImageVerdict(stonewall, site({ width: 600, height: 315 })).why, 'too_small:600x315')
})

Deno.test('a platform listing is not the venue\'s own site', () => {
  const bnb = { ...stonewall, website: 'https://www.misterbandb.com/en/lodging/elegant-house-96831' }
  assertEquals(
    venueImageVerdict(bnb, site({ url: 'https://www.misterbandb.com/get_image/hosting/x.jpg', sourceRef: bnb.website! })).why,
    'platform_site',
  )
  assertEquals(venueImageVerdict({ ...stonewall, website: 'https://www.facebook.com/stonewallinn' }, site()).why, 'platform_site')
})

Deno.test('a page whose title does not name the venue is refused (hijacked domain)', () => {
  assertEquals(venueImageVerdict(stonewall, site({ text: 'Best No GamStop UK Casinos 2026' })).why, 'page_does_not_name_venue')
})

Deno.test("a site builder's stock photo is not the venue", () => {
  const godaddy = { ...stonewall, name: "Gil's Taste of Taos", website: 'https://gilstasteoftaos.com' }
  assertEquals(
    venueImageVerdict(godaddy, site({ url: 'https://img1.wsimg.com/isteam/stock/20404', text: "Gil's Taste of Taos" })).why,
    'stock_image',
  )
})

Deno.test('licence, credit and https are required', () => {
  assertEquals(venueImageVerdict(stonewall, site({ url: 'http://thestonewallinnnyc.com/a.jpg' })).why, 'not_https')
  assertEquals(venueImageVerdict(stonewall, site({ license: null })).why, 'no_license')
  assertEquals(venueImageVerdict(stonewall, site({ attribution: '' })).why, 'no_attribution')
})
