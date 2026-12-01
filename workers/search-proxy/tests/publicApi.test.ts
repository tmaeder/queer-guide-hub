import { afterEach, describe, expect, it, vi } from 'vitest';
import worker, { type Env } from '../src/index';

const env = () =>
  ({
    SESSION_CACHE: {
      get: vi.fn().mockResolvedValue('0'),
      put: vi.fn().mockResolvedValue(undefined),
    },
    ALLOWED_ORIGINS: 'https://queer.guide',
  }) as unknown as Env;
const ctx = { waitUntil: vi.fn() } as unknown as ExecutionContext;
afterEach(() => vi.unstubAllGlobals());

describe('public API hostname recovery', () => {
  it('serves discovery with real quota headers and preserves search hostname behavior', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const response = await worker.fetch(new Request('https://api.queer.guide/'), env(), ctx);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      pages: 'https://api.queer.guide/api/v1/pages',
      docs: 'https://queer.guide/docs',
    });
    expect(response.headers.get('RateLimit-Remaining')).toBe('59');
    expect(response.headers.get('Link')).toContain('service-desc');
    expect(fetch).not.toHaveBeenCalled();
    expect(
      (await worker.fetch(new Request('https://search.queer.guide/'), env(), ctx)).status,
    ).toBe(405);
    const head = await worker.fetch(
      new Request('https://api.queer.guide/', { method: 'HEAD' }),
      env(),
      ctx,
    );
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
  });
  it.each(['/api/v1/pages?prefix=travel', '/api/v1/pages/home', '/openapi.json'])(
    'forwards only anonymous JSON reads: %s',
    async (path) => {
      const fetch = vi.fn().mockResolvedValue(Response.json({ public: true }));
      vi.stubGlobal('fetch', fetch);
      const response = await worker.fetch(
        new Request('https://api.queer.guide' + path, {
          headers: {
            Authorization: 'Bearer private',
            Cookie: 'session=private',
            Accept: 'text/html',
          },
        }),
        env(),
        ctx,
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ public: true });
      expect(fetch).toHaveBeenCalledWith(
        'https://queer.guide' + path,
        expect.objectContaining({
          method: 'GET',
          headers: { Accept: 'application/json' },
          redirect: 'error',
        }),
      );
      expect(response.headers.get('Cache-Control')).toBe('no-store');
    },
  );
  it('preserves JSON errors and HEAD while refusing writes and private route proxies', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(Response.json({ error: { code: 'PAGE_NOT_FOUND' } }, { status: 404 }));
    vi.stubGlobal('fetch', fetch);
    const missing = await worker.fetch(
      new Request('https://api.queer.guide/api/v1/pages/missing'),
      env(),
      ctx,
    );
    expect(missing.status).toBe(404);
    expect((await missing.json()).error.code).toBe('PAGE_NOT_FOUND');
    fetch.mockResolvedValueOnce(
      new Response(null, { headers: { 'Content-Type': 'application/json' } }),
    );
    const head = await worker.fetch(
      new Request('https://api.queer.guide/api/v1/pages/home', { method: 'HEAD' }),
      env(),
      ctx,
    );
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
    fetch.mockClear();
    expect(
      (
        await worker.fetch(
          new Request('https://api.queer.guide/api/v1/pages', { method: 'POST' }),
          env(),
          ctx,
        )
      ).status,
    ).toBe(405);
    expect(
      (await worker.fetch(new Request('https://api.queer.guide/api/private/messages'), env(), ctx))
        .status,
    ).toBe(404);
    expect(fetch).not.toHaveBeenCalled();
  });
  it('returns bounded JSON errors for bad upstream formats, redirects and failures', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    for (const upstream of [
      async () => new Response('<html>SPA</html>', { headers: { 'Content-Type': 'text/html' } }),
      async () => {
        throw new Error('private backend failure');
      },
    ]) {
      fetch.mockImplementationOnce(upstream);
      const response = await worker.fetch(
        new Request('https://api.queer.guide/openapi.json'),
        env(),
        ctx,
      );
      expect(response.status).toBe(502);
      expect((await response.json()).code).toBe('upstream_error');
    }
  });
  it('keeps API quotas and preflight in the existing rate limiter', async () => {
    const e = env();
    vi.mocked(e.SESSION_CACHE.get).mockResolvedValue('60');
    const limited = await worker.fetch(new Request('https://api.queer.guide/'), e, ctx);
    expect(limited.status).toBe(429);
    expect(limited.headers.get('Retry-After')).toMatch(/^\d+$/);
    const preflight = await worker.fetch(
      new Request('https://api.queer.guide/api/v1/pages', { method: 'OPTIONS' }),
      e,
      ctx,
    );
    expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });
});
