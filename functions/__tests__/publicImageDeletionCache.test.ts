/** @vitest-environment jsdom */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('../../supabase/functions/_shared/supabase-client.ts', () => ({
  getServiceClient: vi.fn(),
}));
const fetchMock = vi.fn();
const url = 'https://img.queer.guide/cms-media-owner/abc.webp';
beforeEach(() => {
  vi.stubGlobal('Deno', {
    env: {
      get: (key: string) =>
        ({
          IMAGE_CDN_ADMIN_SECRET: 'admin',
          CLOUDFLARE_CACHE_PURGE_TOKEN: 'scoped-purge-token',
          CLOUDFLARE_API_TOKEN: 'read-only-token',
          CLOUDFLARE_ZONE_ID: 'zone',
        })[key],
    },
  });
  vi.stubGlobal('fetch', fetchMock);
  fetchMock
    .mockReset()
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ success: true })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ success: true })));
});
afterEach(() => vi.unstubAllGlobals());
async function remove(aliases: string[] = []) {
  const modulePath = '../../supabase/functions/_shared/public-image-r2.ts';
  const { deleteR2Image } = await import(modulePath);
  return deleteR2Image(url, aliases);
}
it('purges originals, thumbnails and legacy transformed variants after deleting origin bytes', async () => {
  await remove(['https://img.queer.guide/r/legacy']);
  expect(fetchMock.mock.calls[0][1].method).toBe('DELETE');
  expect(fetchMock.mock.calls[1][0]).toBe(
    'https://api.cloudflare.com/client/v4/zones/zone/purge_cache',
  );
  expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe('Bearer scoped-purge-token');
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
    files: [
      url,
      'https://img-origin.queer.guide/cms-media-owner/abc.webp',
      'https://img.queer.guide/thumb/cms-media-owner/abc.webp',
      'https://img-origin.queer.guide/thumb/cms-media-owner/abc.webp',
      'https://img.queer.guide/r/legacy',
      'https://img-origin.queer.guide/r/legacy',
      'https://img.queer.guide/r/legacy?source_format=webp',
      'https://img-origin.queer.guide/r/legacy?source_format=webp',
      'https://img.queer.guide/r/legacy?source_format=webp-v2',
      'https://img-origin.queer.guide/r/legacy?source_format=webp-v2',
    ],
  });
  expect(fetchMock.mock.calls[2][0]).toBe(
    'https://api.cloudflare.com/client/v4/zones/zone/purge_cache',
  );
  expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({
    prefixes: [
      'img.queer.guide/r/legacy',
      'img-origin.queer.guide/r/legacy',
      'img.queer.guide/cdn-cgi/image/',
    ],
  });
});
it('keeps ordinary upload deletion limited to its own cache entries', async () => {
  await remove();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(JSON.parse(fetchMock.mock.calls[1][1].body).files).toHaveLength(4);
});
it('does not report successful deletion when cache purge fails', async () => {
  fetchMock
    .mockReset()
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ success: false }), { status: 403 }));
  await expect(remove()).rejects.toThrow('Cloudflare cache purge failed: 403');
});
it('requires configured purge credentials before removing origin bytes', async () => {
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
  await expect(remove()).rejects.toThrow('cache purge not configured');
  expect(fetchMock).not.toHaveBeenCalled();
});
