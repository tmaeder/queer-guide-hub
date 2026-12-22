import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { facebookPageId } from './logo-quality.ts'

Deno.test('facebookPageId reads a page from the link shapes stored on venues and organizations', () => {
  // Shapes seen in venues.social_links / organizations.social.
  assertEquals(facebookPageId('https://www.facebook.com/BeatnixOnHalsted/'), 'BeatnixOnHalsted')
  assertEquals(facebookPageId('https://www.facebook.com/BlendXLams/'), 'BlendXLams')
  assertEquals(facebookPageId('facebook.com/dieselpeoria'), 'dieselpeoria')
  assertEquals(facebookPageId('https://m.facebook.com/profile.php?id=100064123456789'), '100064123456789')
  assertEquals(facebookPageId('https://www.facebook.com/pages/Club-X/123456789012'), '123456789012')
  assertEquals(facebookPageId('https://www.facebook.com/pages/category/Bar/Club-X-123456789012/'), '123456789012')
  // Not a page: Facebook features, other hosts, look-alike domains.
  for (const v of ['https://www.facebook.com/groups/12345678', 'https://www.facebook.com/events/987654321',
    'https://www.facebook.com/sharer/sharer.php?u=x', 'https://www.facebook.com/', 'https://www.facebook.com/profile.php',
    'https://instagram.com/club', 'https://notfacebook.com/club', 'https://facebook.com.evil.example/club', '', null]) {
    assertEquals(facebookPageId(v), null, String(v))
  }
})
