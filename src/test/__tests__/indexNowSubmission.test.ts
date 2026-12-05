import { describe, expect, it, vi } from 'vitest';
import { submissionUrls, submitIndexNow } from '../../../scripts/seo-indexnow.mjs';

const key = '0123456789abcdef0123456789abcdef';
const url = 'https://queer.guide/city/berlin';

function fixture(markup = `<link rel="canonical" href="${url}">`, status = 200) {
  return vi.fn(async (target: string, options?: RequestInit) => {
    if (target.endsWith(`${key}.txt`)) return new Response(key);
    if (options?.method === 'POST') return new Response(null, { status: 202 });
    return new Response(markup, { status, headers: { 'Content-Type': 'text/html' } });
  });
}

describe('IndexNow public submissions', () => {
  it.each(['https://example.com/city/berlin', 'https://queer.guide/admin',
    'https://queer.guide/city/berlin?private=1', 'https://queer.guide/city/berlin#fragment',
    'https://user:password@queer.guide/city/berlin'])(
    'rejects noncanonical or private scope: %s', (value) => {
      expect(() => submissionUrls([value])).toThrow();
    },
  );

  it('validates ownership and public HTML before submitting, without claiming indexing', async () => {
    const fetcher = fixture();
    const result = await submitIndexNow([url, url], key, fetcher);
    expect(result).toMatchObject({ http_status: 202, urls: 1, accepted: true,
      ownership_verified: true, indexing_confirmed: false, key_validation_pending: true });
    const calls = fetcher.mock.calls;
    expect(calls).toHaveLength(3);
    expect(calls[2][0]).toBe('https://api.indexnow.org/indexnow');
    expect(JSON.parse(calls[2][1]!.body as string).urlList).toEqual([url]);
  });

  it.each([
    '<meta name="robots" content="noindex,follow">',
    '<meta name="bingbot" content="noindex">',
    '<meta name="robots" content="none">',
    '<link href="https://queer.guide/city/paris" rel="canonical">',
    '',
  ])('does not notify engines about excluded or noncanonical HTML', async (markup) => {
    const fetcher = fixture(markup);
    await expect(submitIndexNow([url], key, fetcher)).rejects.toThrow();
    expect(fetcher.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
  });

  it('rejects an ownership mismatch before reading pages', async () => {
    const fetcher = vi.fn(async () => new Response('different-key'));
    await expect(submitIndexNow([url], key, fetcher)).rejects.toThrow('Ownership');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('honours X-Robots-Tag and real errors', async () => {
    for (const status of [200, 404, 500]) {
      const fetcher = vi.fn(async (target: string) => target.endsWith('.txt')
        ? new Response(key)
        : new Response(`<link rel="canonical" href="${url}">`, {
          status, headers: { 'Content-Type': 'text/html', 'X-Robots-Tag': 'noindex' },
        }));
      await expect(submitIndexNow([url], key, fetcher)).rejects.toThrow();
      expect(fetcher).toHaveBeenCalledTimes(2);
    }
  });
});
