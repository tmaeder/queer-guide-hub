import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { blueskyHandle, socialAvatarAutomatic } from './logo-quality.ts'

Deno.test('blueskyHandle reads profile links, bare handles and DIDs', () => {
  assertEquals(blueskyHandle('https://bsky.app/profile/Queer.Guide'), 'queer.guide')
  assertEquals(blueskyHandle('bsky.app/profile/did:plc:z72i7hdynmk6r22z27h6tvur'), 'did:plc:z72i7hdynmk6r22z27h6tvur')
  assertEquals(blueskyHandle('@venue.bsky.social'), 'venue.bsky.social')
  assertEquals(blueskyHandle('https://bsky.app/'), null)
  assertEquals(blueskyHandle('https://example.com/profile/x.bsky.social'), null)
  assertEquals(blueskyHandle(''), null)
})

Deno.test('a social avatar is automatic only when the detector ran and saw no person', () => {
  assertEquals(socialAvatarAutomatic(0, 0.5), true)
  assertEquals(socialAvatarAutomatic(0.49, 0.5), true)
  assertEquals(socialAvatarAutomatic(0.5, 0.5), false)
  assertEquals(socialAvatarAutomatic(0.98, 0.5), false)
  // Detector unavailable: fail closed, to review.
  assertEquals(socialAvatarAutomatic(null, 0.5), false)
})
