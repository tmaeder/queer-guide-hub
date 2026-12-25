import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { blueskyHandle, parseLogoKind, socialAvatarAutomatic } from './logo-quality.ts'

Deno.test('blueskyHandle reads profile links, bare handles and DIDs', () => {
  assertEquals(blueskyHandle('https://bsky.app/profile/Queer.Guide'), 'queer.guide')
  assertEquals(blueskyHandle('bsky.app/profile/did:plc:z72i7hdynmk6r22z27h6tvur'), 'did:plc:z72i7hdynmk6r22z27h6tvur')
  assertEquals(blueskyHandle('@venue.bsky.social'), 'venue.bsky.social')
  assertEquals(blueskyHandle('https://bsky.app/'), null)
  assertEquals(blueskyHandle('https://example.com/profile/x.bsky.social'), null)
  assertEquals(blueskyHandle(''), null)
})

Deno.test('a social avatar is automatic only with no person AND a brand-mark verdict', () => {
  assertEquals(socialAvatarAutomatic(0, 0.5, 'logo'), true)
  assertEquals(socialAvatarAutomatic(0.49, 0.5, 'logo'), true)
  assertEquals(socialAvatarAutomatic(0.5, 0.5, 'logo'), false)
  assertEquals(socialAvatarAutomatic(0.98, 0.5, 'logo'), false)
  // A poster, card or drawing goes to review.
  assertEquals(socialAvatarAutomatic(0, 0.5, 'other'), false)
  // Either check unavailable: fail closed, to review.
  assertEquals(socialAvatarAutomatic(null, 0.5, 'logo'), false)
  assertEquals(socialAvatarAutomatic(0, 0.5, null), false)
  assertEquals(socialAvatarAutomatic(0, 0.5), false)
})

Deno.test('parseLogoKind reads only a leading LOGO or OTHER', () => {
  assertEquals(parseLogoKind('LOGO'), 'logo')
  assertEquals(parseLogoKind(' logo.'), 'logo')
  assertEquals(parseLogoKind('OTHER'), 'other')
  assertEquals(parseLogoKind('Logo: a brand logo'), 'logo')
  assertEquals(parseLogoKind('LOGOTYPE'), null)
  assertEquals(parseLogoKind('It is a logo'), null)
  assertEquals(parseLogoKind(undefined), null)
})
