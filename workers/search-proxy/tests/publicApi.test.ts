import { afterEach, describe, expect, it, vi } from 'vitest';
import worker, { type Env } from '../src/index';
import { publicPages } from '../../../functions/api/v1/pages';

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
  it.each([
    '/api/v1/pages?prefix=travel',
    '/api/v1/pages/home',
    '/api/v1/pages/does-not-exist',
    '/api/v1/pages?unknown=1',
  ])('uses the same content contract without origin requests or credentials: %s', async (path) => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const request = new Request('https://api.queer.guide' + path, {
      headers: { Authorization: 'Bearer private', Cookie: 'session=private', Accept: 'text/html' },
    });
    const response = await worker.fetch(request, env(), ctx);
    const original = publicPages(request);
    expect(response.status).toBe(original.status);
    expect(await response.json()).toEqual(await original.json());
    expect(fetch).not.toHaveBeenCalled();
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('RateLimit')).toContain('"search";a=59;w=');
  });
  it('serves bundled OpenAPI on GET and HEAD without an origin dependency', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const response = await worker.fetch(
      new Request('https://api.queer.guide/openapi.json'),
      env(),
      ctx,
    );
    expect(response.status).toBe(200);
    expect((await response.json()).servers).toContainEqual(
      expect.objectContaining({ url: 'https://api.queer.guide' }),
    );
    const head = await worker.fetch(
      new Request('https://api.queer.guide/openapi.json', { method: 'HEAD' }),
      env(),
      ctx,
    );
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
    expect(fetch).not.toHaveBeenCalled();
  });
  it('preserves HEAD and rejects writes, malformed slugs and private routes', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const head = await worker.fetch(
      new Request('https://api.queer.guide/api/v1/pages/home', { method: 'HEAD' }),
      env(),
      ctx,
    );
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
    for (const path of ['/api/v1/pages', '/openapi.json']) {
      const response = await worker.fetch(
        new Request('https://api.queer.guide' + path, { method: 'POST' }),
        env(),
        ctx,
      );
      expect(response.status).toBe(405);
      expect(response.headers.get('Allow')).toBe('GET, HEAD, OPTIONS');
    }
    expect(
      (await worker.fetch(new Request('https://api.queer.guide/api/v1/pages/%ZZ'), env(), ctx))
        .status,
    ).toBe(400);
    expect(
      (await worker.fetch(new Request('https://api.queer.guide/api/private/messages'), env(), ctx))
        .status,
    ).toBe(404);
    expect(fetch).not.toHaveBeenCalled();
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
