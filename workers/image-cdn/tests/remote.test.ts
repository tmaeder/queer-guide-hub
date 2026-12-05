import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../src/index';
import { decodeSource } from '../src/remote';
import { toR2ImageUrl } from '../../../src/utils/imageHost';

type WorkerEnv = Parameters<typeof worker.fetch>[1];
const SRC = 'https://cdn.shopify.com/s/files/1/a b/ünï.jpg?v=1&w=2';
const png = new Uint8Array(200).fill(7);
const webp = new Uint8Array(200);
webp.set([82, 73, 70, 70, 192, 0, 0, 0, 87, 69, 66, 80]);
const compatibleUrl = (source = SRC) => `${toR2ImageUrl(source)}?source_format=webp-v2`;
const avifStored = () => ({
  size: 200,
  etag: 'original',
  httpEtag: '"original"',
  httpMetadata: { contentType: 'image/avif' },
  body: new Blob([png]).stream(),
});

function setup(stored: unknown = null) {
  const bucket = {
    head: vi.fn(async () => stored),
    get: vi.fn(async () => stored),
    put: vi.fn().mockResolvedValue({ httpEtag: '"created"' }),
  };
  const cache = { match: vi.fn(async () => undefined), put: vi.fn(async () => undefined) };
  vi.stubGlobal('caches', { default: cache });
  const ctx = {
    waitUntil: vi.fn(),
    passThroughOnException: vi.fn(),
  } as unknown as ExecutionContext;
  const env = {
    IMAGES: bucket,
    ALLOWED_ORIGINS: 'https://queer.guide',
    THUMB_WIDTH: '400',
    THUMB_QUALITY: '80',
  } as unknown as WorkerEnv;
  return { bucket, cache, ctx, env };
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('pull-through /r/ route', () => {
  it('never fetches a revoked source again, for GET or HEAD', async () => {
    for (const method of ['GET', 'HEAD']) {
      const { bucket, env, ctx } = setup({ ...avifStored(), customMetadata: { revoked: 'true' } });
      const upstream = vi.fn();
      vi.stubGlobal('fetch', upstream);
      const response = await worker.fetch(new Request(compatibleUrl(), { method }), env, ctx);
      expect(response.status).toBe(404);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(upstream).not.toHaveBeenCalled();
      expect(bucket.put).not.toHaveBeenCalled();
    }
  });

  it('does not recreate or serve a source revoked during its first download', async () => {
    const { bucket, env, ctx } = setup();
    bucket.put.mockResolvedValue(null);
    bucket.get.mockResolvedValueOnce(null).mockResolvedValueOnce({
      ...avifStored(),
      customMetadata: { revoked: 'true' },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(webp, { headers: { 'Content-Type': 'image/webp' } })),
    );
    const response = await worker.fetch(new Request(toR2ImageUrl(SRC)), env, ctx);
    expect(response.status).toBe(404);
    expect(await response.text()).toBe('');
    expect(bucket.put.mock.calls[0][2].onlyIf).toEqual({ etagDoesNotMatch: '*' });
    expect(ctx.waitUntil).not.toHaveBeenCalled();
  });

  it('does not serve a revocation marker after losing a format repair race', async () => {
    const { bucket, env, ctx } = setup(avifStored());
    bucket.put.mockResolvedValue(null);
    bucket.get.mockResolvedValueOnce(avifStored()).mockResolvedValueOnce({
      ...avifStored(),
      customMetadata: { revoked: 'true' },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(webp, { headers: { 'Content-Type': 'image/webp' } })),
    );
    const response = await worker.fetch(new Request(compatibleUrl()), env, ctx);
    expect(response.status).toBe(404);
    expect(await response.text()).toBe('');
  });

  it('serves the winning stored copy after concurrent first downloads', async () => {
    const { bucket, env, ctx } = setup();
    bucket.put.mockResolvedValue(null);
    bucket.get.mockResolvedValueOnce(null).mockResolvedValueOnce(avifStored());
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(webp, { headers: { 'Content-Type': 'image/webp' } })),
    );
    const response = await worker.fetch(new Request(toR2ImageUrl(SRC)), env, ctx);
    expect(response.status).toBe(200);
    expect(response.headers.get('X-Mirror')).toBe('hit');
    expect(response.headers.get('ETag')).toBe('"original"');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(png);
  });
  it('decodes exactly the URL the client encoded', () => {
    const r2 = toR2ImageUrl(SRC);
    expect(r2.startsWith('https://img.queer.guide/r/')).toBe(true);
    expect(decodeSource(r2.split('/r/')[1])?.href).toBe(new URL(SRC).href);
  });

  it('fetches a miss once, stores it in R2 and serves it', async () => {
    const { bucket, ctx, env } = setup();
    const fetchMock = vi.fn(
      async () => new Response(png, { headers: { 'Content-Type': 'image/png' } }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const res = await worker.fetch(new Request(toR2ImageUrl(SRC)), env, ctx);
    expect(res.status).toBe(200);
    expect(res.headers.get('X-Mirror')).toBe('miss');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(bucket.put).toHaveBeenCalledWith(
      expect.stringMatching(/^remote\/[0-9a-f]{64}$/),
      expect.anything(),
      expect.anything(),
    );
    const [url, options] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(new URL(url).searchParams.get('format')).toBe('webp');
    expect((options.headers as Record<string, string>).Accept).toContain('image/avif;q=0');
    expect(options.cache).toBe('no-store');
    expect(bucket.put.mock.calls[0][2].customMetadata.source).toBe(new URL(SRC).href);
  });

  it('renegotiates cached external AVIF masters before resizing with a conditional write', async () => {
    const { bucket, env, ctx } = setup(avifStored());
    bucket.put.mockResolvedValue({ httpEtag: '"new"' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(webp, { headers: { 'Content-Type': 'image/webp' } })),
    );
    const response = await worker.fetch(new Request(compatibleUrl()), env, ctx);
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('image/webp');
    expect(response.headers.get('X-Mirror')).toBe('reformatted');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(webp);
    expect(bucket.put).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(ArrayBuffer),
      expect.objectContaining({ onlyIf: { etagMatches: 'original' } }),
    );
  });

  it('forces an explicit Pexels format and bypasses the previous failed-repair cache', async () => {
    const source = 'https://images.pexels.com/photos/901677/photo.jpeg?auto=compress&dpr=2';
    const { bucket, env, ctx, cache } = setup(avifStored());
    const network = vi.fn(
      async () => new Response(webp, { headers: { 'Content-Type': 'image/webp' } }),
    );
    vi.stubGlobal('fetch', network);
    const response = await worker.fetch(
      new Request(toR2ImageUrl(source) + '?source_format=webp-v3'),
      env,
      ctx,
    );
    expect(response.headers.get('Content-Type')).toBe('image/webp');
    const [requestUrl] = network.mock.calls[0] as unknown as [string];
    const url = new URL(requestUrl);
    expect(url.searchParams.get('fm')).toBe('webp');
    expect(url.searchParams.get('dpr')).toBe('2');
    expect(
      (cache.match.mock.calls as unknown as [Request][]).some(([request]) =>
        (request as Request).url.endsWith('/resize-source-v3'),
      ),
    ).toBe(true);
    expect(bucket.put).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(ArrayBuffer),
      expect.objectContaining({ onlyIf: { etagMatches: 'original' } }),
    );
  });

  it('keeps archived Storage originals byte-identical even when they are AVIF', async () => {
    const { bucket, env, ctx } = setup(avifStored());
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const source =
      'https://xqeacpakadqfxjxjcewc.supabase.co/storage/v1/object/public/city-images/original.avif';
    const response = await worker.fetch(new Request(compatibleUrl(source)), env, ctx);
    expect(response.headers.get('Content-Type')).toBe('image/avif');
    expect(response.headers.get('ETag')).toBe('"original"');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(bucket.put).not.toHaveBeenCalled();
  });

  it('does not resurrect or serve a mirror erased during format renegotiation', async () => {
    const original = avifStored(),
      { bucket, env, ctx } = setup(original);
    bucket.put.mockResolvedValue(null);
    bucket.get.mockResolvedValueOnce(original).mockResolvedValueOnce(null);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(webp, { headers: { 'Content-Type': 'image/webp' } })),
    );
    const response = await worker.fetch(new Request(compatibleUrl()), env, ctx);
    expect(response.status).toBe(404);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.text()).toBe('');
    expect(bucket.put.mock.calls[0][2].onlyIf).toEqual({ etagMatches: 'original' });
  });

  it('retains the existing copy and backs off when an origin cannot negotiate a usable master', async () => {
    const { bucket, cache, env, ctx } = setup(avifStored());
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(png, { headers: { 'Content-Type': 'image/avif' } })),
    );
    const response = await worker.fetch(new Request(compatibleUrl()), env, ctx);
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('image/avif');
    expect(response.headers.get('X-Mirror-Format-Reason')).toBe('unsupported-source');
    expect(bucket.put).not.toHaveBeenCalled();
    expect(cache.put).toHaveBeenCalledWith(expect.any(Request), expect.any(Response));
  });

  it('reports a failed conditional storage write while preserving the existing copy', async () => {
    const { bucket, env, ctx } = setup(avifStored());
    bucket.put.mockRejectedValue(new Error('storage unavailable'));
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(webp, { headers: { 'Content-Type': 'image/webp' } })),
    );
    const response = await worker.fetch(new Request(compatibleUrl()), env, ctx);
    expect(response.status).toBe(200);
    expect(response.headers.get('X-Mirror-Format-Reason')).toBe('storage-write-failed');
    expect(response.headers.get('Content-Type')).toBe('image/avif');
  });

  it('bounds streamed sources even when Content-Length is absent', async () => {
    const { bucket, env, ctx } = setup();
    const cancel = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            new ReadableStream({
              start(controller) {
                controller.enqueue(new Uint8Array(11 * 1024 * 1024));
                controller.enqueue(new Uint8Array(11 * 1024 * 1024));
              },
              cancel,
            }),
            { headers: { 'Content-Type': 'image/png' } },
          ),
      ),
    );
    const response = await worker.fetch(new Request(toR2ImageUrl(SRC)), env, ctx);
    expect(response.status).toBe(404);
    expect(response.headers.get('X-Mirror-Reason')).toBe('too-large');
    expect(cancel).toHaveBeenCalled();
    expect(bucket.put).not.toHaveBeenCalled();
  });

  it('serves a stored copy without touching the source', async () => {
    const stored = {
      size: 4,
      httpEtag: '"e"',
      httpMetadata: { contentType: 'image/webp' },
      body: new Blob([png]).stream(),
    };
    const { env, ctx } = setup(stored);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const res = await worker.fetch(new Request(toR2ImageUrl(SRC)), env, ctx);
    expect(res.headers.get('X-Mirror')).toBe('hit');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses non-images and SVG, and negative-caches the miss', async () => {
    for (const ct of ['text/html', 'image/svg+xml']) {
      const { bucket, cache, env, ctx } = setup();
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(png, { headers: { 'Content-Type': ct } })),
      );
      const res = await worker.fetch(new Request(toR2ImageUrl(SRC)), env, ctx);
      expect(res.status).toBe(404);
      expect(bucket.put).not.toHaveBeenCalled();
      expect(cache.put).toHaveBeenCalled();
    }
  });

  it('mirrors a real image served with a non-image content type (sniffed)', async () => {
    const { bucket, env, ctx } = setup();
    const jpeg = new Uint8Array(200);
    jpeg.set([0xff, 0xd8, 0xff, 0xe0]);
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () => new Response(jpeg, { headers: { 'Content-Type': 'application/octet-stream' } }),
      ),
    );
    const res = await worker.fetch(new Request(toR2ImageUrl(SRC)), env, ctx);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/jpeg');
    expect(bucket.put).toHaveBeenCalled();
  });

  it('refuses private storage URLs and deletes any existing copy', async () => {
    const signed =
      'https://xqeacpakadqfxjxjcewc.supabase.co/storage/v1/object/sign/user-photos/a.jpg?token=abc';
    expect(toR2ImageUrl(signed)).toBe(signed); // the client never sends it here
    const { bucket, env, ctx } = setup({
      size: 4,
      httpMetadata: {},
      body: new Blob([png]).stream(),
    });
    (bucket as unknown as { delete: unknown }).delete = vi.fn();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const token = btoa(signed).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const res = await worker.fetch(new Request(`https://img.queer.guide/r/${token}`), env, ctx);
    expect(res.status).toBe(404);
    expect((bucket as unknown as { delete: ReturnType<typeof vi.fn> }).delete).toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('remembers a gone image for a day but a blocked/rate-limited one for minutes', async () => {
    for (const [status, reason, ttl] of [
      [404, 'upstream-404', 86400],
      [429, 'upstream-429', 900],
      [403, 'upstream-403', 900],
    ] as const) {
      const { env, ctx } = setup();
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response('no', { status })),
      );
      const res = await worker.fetch(new Request(toR2ImageUrl(SRC)), env, ctx);
      expect(res.status).toBe(404);
      expect(res.headers.get('X-Mirror-Reason')).toBe(reason);
      expect(res.headers.get('Cache-Control')).toBe(`public, max-age=${ttl}`);
    }
  });

  it('sends an honest, contactable User-Agent', async () => {
    const { env, ctx } = setup();
    const fetchMock = vi.fn(async (_u: string, init: RequestInit) => {
      expect((init.headers as Record<string, string>)['User-Agent']).toMatch(
        /^QueerGuideImageMirror\/.*queer\.guide/,
      );
      return new Response(png, { headers: { 'Content-Type': 'image/png' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    await worker.fetch(new Request(toR2ImageUrl(SRC)), env, ctx);
    expect(fetchMock).toHaveBeenCalled();
  });

  it('rejects a source pointing back at img.queer.guide', () => {
    const token = btoa('https://img.queer.guide/r/x').replace(/=+$/, '');
    expect(decodeSource(token)).toBeNull();
  });
});
