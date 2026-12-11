import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import {
  pickCorroboratedVenue,
  submissionHasLocation,
  urlHost,
  venueLocationFields,
  type VenueRow,
} from './submission-venue-resolve.ts'

// The live venue the 2026-12-10 rejections should have resolved to.
const lab: VenueRow = {
  id: '9e1c6092-e86d-4f91-b5ec-bf557d27240c',
  name: 'Lab.Oratory',
  address: 'Am Wriezener Bahnhof',
  postal_code: '10243',
  city: 'Berlin',
  city_id: 'berlin',
  country_id: 'de',
  latitude: 52.5114484,
  longitude: 13.4407738,
  website: 'http://www.lab-oratory.de',
}
const strabane: VenueRow = { ...lab, id: 'x', name: 'Laboratory', city: 'South Strabane Township', city_id: 'ss', country_id: 'us', website: null }
const bangkokCastro: VenueRow = { ...lab, id: 'c', name: 'Castro', city: 'Bangkok', city_id: 'bkk', country_id: 'th', website: null }

const gummi = {
  title: 'Gummi',
  venue_name: 'Lab-Oratory',
  ticket_url: 'https://www.lab-oratory.de/gummi',
  images: ['https://www.lab-oratory.de/img/lab.oratory-og.jpg'],
}

Deno.test('urlHost strips www and case, rejects non-urls', () => {
  assertEquals(urlHost('http://WWW.Lab-Oratory.de/x'), 'lab-oratory.de')
  assertEquals(urlHost('lab-oratory.de'), 'lab-oratory.de')
  assertEquals(urlHost('mailto:a@b.c'), null)
  assertEquals(urlHost(''), null)
})

Deno.test('submissionHasLocation mirrors what the pipeline accepts', () => {
  assertEquals(submissionHasLocation(gummi), false)
  assertEquals(submissionHasLocation({ city: 'Berlin' }), true)
  assertEquals(submissionHasLocation({ address: 'Spitalgasse 5, Zürich' }), true)
  assertEquals(submissionHasLocation({ latitude: 52.5, longitude: 13.4 }), true)
  assertEquals(submissionHasLocation({ latitude: 0, longitude: 0 }), false)
  assertEquals(submissionHasLocation({ city: '  ' }), false)
})

Deno.test('a link-scanned Lab.Oratory night resolves by website host', () => {
  const out = pickCorroboratedVenue([{ venue: lab, score: 1 }, { venue: strabane, score: 0.64 }], gummi)
  assertEquals(out.venue?.id, lab.id)
  assertEquals('signal' in out ? out.signal : null, 'website_host')
})

Deno.test('a name-only match with no second signal is refused', () => {
  const out = pickCorroboratedVenue([{ venue: lab, score: 1 }], { venue_name: 'Lab-oratory' })
  assertEquals(out, { venue: null, reason: 'uncorroborated' })
})

Deno.test('a namesake in another country is refused (Castro, SF vs Castro, Bangkok)', () => {
  const out = pickCorroboratedVenue([{ venue: bangkokCastro, score: 1 }], {
    venue_name: 'Castro',
    country_id: 'us',
    ticket_url: 'https://gaycities.com/x',
  })
  assertEquals(out.venue, null)
})

Deno.test('the submission city corroborates', () => {
  const out = pickCorroboratedVenue([{ venue: strabane, score: 0.97 }], { venue_name: 'Laboratory', city_id: 'ss' })
  assertEquals('signal' in out ? out.signal : null, 'city')
})

Deno.test('a weak top match is refused', () => {
  assertEquals(pickCorroboratedVenue([{ venue: lab, score: 0.9 }], gummi), { venue: null, reason: 'weak_match' })
})

Deno.test('two near-equal candidates are ambiguous', () => {
  const twin = { ...lab, id: 'twin', city: 'Hamburg', city_id: 'hh' }
  assertEquals(pickCorroboratedVenue([{ venue: lab, score: 1 }, { venue: twin, score: 0.95 }], gummi), {
    venue: null,
    reason: 'ambiguous',
  })
})

Deno.test('no candidates', () => {
  assertEquals(pickCorroboratedVenue([], gummi), { venue: null, reason: 'no_candidate' })
})

Deno.test('venueLocationFields writes the manual-pick shape', () => {
  assertEquals(venueLocationFields(lab), {
    venue_id: '9e1c6092-e86d-4f91-b5ec-bf557d27240c',
    venue_name: 'Lab.Oratory',
    address: 'Am Wriezener Bahnhof',
    postal_code: '10243',
    city: 'Berlin',
    city_id: 'berlin',
    country_id: 'de',
    latitude: 52.5114484,
    longitude: 13.4407738,
  })
})
