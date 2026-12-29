import { webcrypto } from 'node:crypto';
import { expect, it, vi, afterEach } from 'vitest';
import { verifyAdultAffirmation } from '../../_lib/adultAffirmation';
import { onRequestPost } from './affirm';

const origin = 'https://queer.guide';
const url = origin + '/api/adult/affirm';
const key = webcrypto.randomUUID();
afterEach(() => {
  vi.unstubAllGlobals();
});

function post(source: string, confirmation: string, secret: string = key) {
  const request = new Request(url, {
    method: 'POST',
    headers: { origin: source, 'x-qg-age-affirmation': confirmation },
  });
  return onRequestPost({ request, env: { AGE_AFFIRMATION_SECRET: secret } } as Parameters<
    typeof onRequestPost
  >[0]);
}

it('requires same-origin confirmation and a configured signing key', async () => {
  expect((await post('https://example.org', 'confirmed')).status).toBe(403);
  expect((await post(origin, '')).status).toBe(400);
  expect((await post(origin, 'confirmed', '')).status).toBe(503);
});

it('returns a private, signed API cookie only after confirmation', async () => {
  vi.stubGlobal('crypto', webcrypto);
  const response = await post(origin, 'confirmed');
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('x-robots-tag')).toContain('noindex');
  const cookie = response.headers.get('set-cookie')!;
  expect(cookie).toContain('Path=/api; HttpOnly; Secure; SameSite=Lax');
  const request = new Request(url, { headers: { cookie: cookie.split(';')[0] } });
  expect(await verifyAdultAffirmation(request, key)).toBe(true);
});
