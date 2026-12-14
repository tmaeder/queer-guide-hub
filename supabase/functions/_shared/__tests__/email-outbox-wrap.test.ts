import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { renderOutboxPayload } from '../email-outbox.ts';

const BRANDING = { from_name: 'The Queer Guide', from_address: 'noreply@queer.guide', wrapper_bg: '#EDEDE6', wrapper_fg: '#111111' };
const base = { category: 'transactional', from: 'x', to: 'a@b.test', subject: 's', html: '<p>Body</p>', text: 'Body', headers: {} };

Deno.test('a payload without wrap passes through unchanged', () => {
  assertEquals(renderOutboxPayload(base, BRANDING), base);
});

Deno.test('wrap applies the branded shell and drops the wrap key', () => {
  const out = renderOutboxPayload({
    ...base,
    wrap: { heading: 'Is this your place?', message_class: 'contribution', reason: 'Because.',
      action: { label: 'Take over this listing', url: 'https://queer.guide/claim/t' } },
  }, BRANDING);
  assertEquals('wrap' in out, false);
  const html = String(out.html);
  assertStringIncludes(html, 'Is this your place?');
  assertStringIncludes(html, 'href="https://queer.guide/claim/t"');
  assertStringIncludes(html, '#FF1F8F');
  assertStringIncludes(html, '<p>Body</p>');
  assertStringIncludes(String(out.text), 'Take over this listing: https://queer.guide/claim/t');
});

Deno.test('wrap rejects a non-https action and an unknown class', () => {
  const out = renderOutboxPayload({
    ...base,
    wrap: { message_class: 'nope', action: { label: 'Go', url: 'javascript:alert(1)' } },
  }, BRANDING);
  const html = String(out.html);
  assert(!html.includes('javascript:'), 'unsafe url must not render');
  assertStringIncludes(html, '#00B4E6');
});
