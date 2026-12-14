import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { toPlainText, wrapHtml } from './branding.ts';

// The footer once carried a postal address that was the owner's private home.
// No email may print a street address: a 4-digit postcode followed by a city.
const POSTCODE = /\b\d{4,5}\s+[A-ZÄÖÜ][a-zäöü]+/;
const branding = { from_name: 'The Queer Guide', from_address: 'noreply@queer.guide', wrapper_bg: '#EDEDE6', wrapper_fg: '#111111' };

Deno.test('email footer carries no postal address', () => {
  const html = wrapHtml('<p>Hello</p>', branding, { reason: 'Because.', subject: 'Hi' });
  const text = toPlainText('<p>Hello</p>', { reason: 'Because.', subject: 'Hi' });
  assertEquals(POSTCODE.test(html), false);
  assertEquals(POSTCODE.test(text), false);
  assertEquals(html.includes('queer.guide'), true);
});
