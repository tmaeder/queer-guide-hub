import { afterEach, expect, it, vi } from 'vitest';
import { onRequestPost } from './navigation';
afterEach(() => vi.unstubAllGlobals());

it('only counts same-origin, grouped, non-automated internal views', async () => {
  const send = vi.fn().mockResolvedValue({ ok: true });
  vi.stubGlobal('fetch', send);
  const submit = async (headers: Record<string, string>) => {
    const request = Object.assign(
      new Request('https://queer.guide/api/navigation', {
        method: 'POST',
        headers: {
          origin: 'https://queer.guide',
          'sec-fetch-site': 'same-origin',
          'sec-fetch-dest': 'empty',
          'user-agent': 'Mozilla/5.0 Chrome/160 Safari/537.36',
          'x-qg-page': '/news',
          ...headers,
        },
      }),
      { cf: { country: 'SG' } },
    );
    const waitUntil = vi.fn();
    return onRequestPost({
      request,
      waitUntil,
      env: { SUPABASE_URL: 'https://example.org', SUPABASE_SERVICE_ROLE_KEY: 'fixture' },
    } as unknown as Parameters<typeof onRequestPost>[0]);
  };
  await submit({ origin: 'https://other.example' });
  await submit({ 'x-qg-page': '/admin/analytics' });
  await submit({ 'x-qg-page': '/share/private-token' });
  await submit({ 'x-qg-page': '/venues?query=private' });
  await submit({ 'user-agent': 'QueerGuideE2E/1' });
  await submit({ 'x-qg-synthetic': 'test' });
  await submit({ dnt: '1' });
  expect(send).not.toHaveBeenCalled();
  expect((await submit({ 'x-qg-page': '/venues/*' })).status).toBe(204);
  expect(send).toHaveBeenCalledOnce();
  expect(JSON.parse(send.mock.calls[0][1].body)).toEqual({
    p_device: 'desktop',
    p_page: '/venues/*',
    p_country: 'SG',
    p_source: 'Internal navigation',
    p_browser: 'Chrome',
  });
});
