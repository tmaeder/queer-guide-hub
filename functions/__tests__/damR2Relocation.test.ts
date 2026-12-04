/** @vitest-environment jsdom */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({
  handler: null as null | ((req: Request) => Promise<Response>),
  row: {} as Record<string, unknown>,
  upload: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  deleted: vi.fn(),
  purged: vi.fn(),
  fetch: vi.fn(),
  privateDeleted: vi.fn(),
}));
vi.mock('../../supabase/functions/_shared/supabase-client.ts', () => ({
  getServiceClient: () => ({
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data:
              table === 'cms_media'
                ? state.row
                : { owner_id: '12345678-1234-1234-1234-123456789abc' },
            error: null,
          }),
        }),
      }),
      update: (patch: unknown) => {
        state.update(patch);
        return { eq: async () => ({ error: null }) };
      },
      delete: () => ({ eq: state.remove }),
    }),
    storage: { from: () => ({ upload: state.upload }) },
  }),
  requireAdmin: async () => ({ userId: '12345678-1234-1234-1234-123456789abc' }),
  getCorsHeaders: () => ({}),
  jsonResponse: (data: unknown, status = 200) => new Response(JSON.stringify(data), { status }),
  errorResponse: (error: string, status = 400) =>
    new Response(JSON.stringify({ error }), { status }),
}));
vi.mock('../../supabase/functions/_shared/public-image-r2.ts', () => ({
  deleteR2Image: (...args: unknown[]) => state.deleted(...args),
  purgeR2ImageCache: (...args: unknown[]) => state.purged(...args),
}));
vi.mock('../../supabase/functions/_shared/private-image-r2.ts', () => ({
  uploadPrivateImage: (...args: unknown[]) => state.upload(...args),
  deletePrivateImage: (...args: unknown[]) => state.privateDeleted(...args),
}));
vi.mock('../../supabase/functions/_shared/logo-mirror.ts', () => ({ mirrorImageToR2: vi.fn() }));
const source = 'https://img.queer.guide/cms-media-owner/abc.webp';
const post = () =>
  state.handler!(
    new Request('https://example.test', {
      method: 'POST',
      body: JSON.stringify({ id: 'asset-1', access_level: 'internal' }),
    }),
  );
beforeEach(async () => {
  state.row = {
    id: 'asset-1',
    storage_bucket: 'r2',
    storage_path: null,
    source_url: source,
    mime_type: 'image/webp',
  };
  state.upload.mockReset().mockResolvedValue({ id: 'private-fixture' });
  state.privateDeleted.mockReset().mockResolvedValue(undefined);
  state.update.mockReset();
  state.remove.mockReset().mockResolvedValue({ error: null });
  state.deleted.mockReset().mockResolvedValue(undefined);
  state.purged.mockReset().mockResolvedValue(undefined);
  state.fetch.mockReset().mockResolvedValue(new Response(new Uint8Array(120)));
  vi.stubGlobal('fetch', state.fetch);
  vi.stubGlobal('Deno', {
    serve: (handler: typeof state.handler) => {
      state.handler = handler;
    },
  });
  vi.resetModules();
  const entrypoint = '../../supabase/functions/dam-relocate-asset/index.ts';
  await import(entrypoint);
});
afterEach(() => vi.unstubAllGlobals());
it('moves R2 bytes to private storage before updating access metadata', async () => {
  expect((await post()).status).toBe(200);
  expect(state.upload).toHaveBeenCalledWith(
    'dam-private',
    'internal/asset-1-abc.webp',
    '12345678-1234-1234-1234-123456789abc',
    expect.any(Uint8Array),
    'image/webp',
  );
  expect(state.deleted).toHaveBeenCalledWith(source);
  expect(state.deleted.mock.invocationCallOrder[0]).toBeLessThan(
    state.update.mock.invocationCallOrder[0],
  );
  expect(state.update).toHaveBeenCalledWith({
    access_level: 'internal',
    storage_bucket: 'dam-private',
    storage_path: 'internal/asset-1-abc.webp',
    source_url: null,
  });
});
it('keeps metadata public if public-byte removal fails', async () => {
  state.deleted.mockRejectedValue(new Error('R2 unavailable'));
  expect((await post()).status).toBe(500);
  expect(state.update).not.toHaveBeenCalled();
});
it('keeps public bytes when private storage upload fails', async () => {
  state.upload.mockRejectedValue(new Error('upload unavailable'));
  expect((await post()).status).toBe(500);
  expect(state.deleted).not.toHaveBeenCalled();
  expect(state.update).not.toHaveBeenCalled();
});
it('refuses non-CDN sources before fetching', async () => {
  state.row.source_url = 'https://example.invalid/secret';
  expect((await post()).status).toBe(400);
  expect(state.fetch).not.toHaveBeenCalled();
});

it('leaves public bytes and metadata untouched when cache purge is unavailable', async () => {
  state.purged.mockRejectedValue(new Error('Cloudflare access denied'));
  expect((await post()).status).toBe(503);
  expect(state.fetch).not.toHaveBeenCalled();
  expect(state.upload).not.toHaveBeenCalled();
  expect(state.deleted).not.toHaveBeenCalled();
  expect(state.update).not.toHaveBeenCalled();
});
