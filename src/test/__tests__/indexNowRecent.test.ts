import { describe, expect, it, vi } from 'vitest';
import {
  cutoffDate,
  parseSitemap,
  pruneState,
  run,
  selectCandidates,
} from '../../../scripts/seo-indexnow-recent.mjs';

const key = '0123456789abcdef0123456789abcdef';
const CHECK = 'https://queer-guide.pages.dev';
const now = new Date('2026-12-13T09:00:00Z');

const urlset = (rows: Array<[string, string?]>) =>
  `<urlset>${rows
    .map(
      ([loc, lastmod]) =>
        `<url><loc>${loc}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}</url>`,
    )
    .join('')}</urlset>`;

describe('IndexNow recent-change selection', () => {
  it('parses url and sitemap entries and decodes entities', () => {
    expect(
      parseSitemap(
        '<sitemapindex><sitemap><loc>https://queer.guide/sitemap-news.xml?part=0&amp;x=1</loc></sitemap></sitemapindex>',
      ),
    ).toEqual([{ loc: 'https://queer.guide/sitemap-news.xml?part=0&x=1', lastmod: undefined }]);
    expect(parseSitemap(urlset([['https://queer.guide/news/a', '2026-12-12T10:00:00Z']]))).toEqual([
      { loc: 'https://queer.guide/news/a', lastmod: '2026-12-12' },
    ]);
  });

  it('keeps recent public URLs not yet submitted for that lastmod, newest first', () => {
    const entries = [
      { loc: 'https://queer.guide/news/old', lastmod: '2026-12-01' },
      { loc: 'https://queer.guide/news/a', lastmod: '2026-12-12' },
      { loc: 'https://queer.guide/news/b', lastmod: '2026-12-13' },
      { loc: 'https://queer.guide/news/done', lastmod: '2026-12-12' },
      { loc: 'https://queer.guide/news/changed', lastmod: '2026-12-13' },
      { loc: 'https://queer.guide/pride/2026', lastmod: '2026-12-13' },
      { loc: 'https://queer.guide/news/nolastmod' },
      { loc: 'https://queer.guide/news/a', lastmod: '2026-12-12' },
    ];
    const state = {
      'https://queer.guide/news/done': '2026-12-12',
      'https://queer.guide/news/changed': '2026-12-12',
    };
    const picked = selectCandidates(entries, { cutoff: cutoffDate(2, now), state });
    expect(picked.map((e) => e.loc)).toEqual([
      'https://queer.guide/news/b',
      'https://queer.guide/news/changed',
      'https://queer.guide/news/a',
    ]);
  });

  it('forgets submissions older than the retention window', () => {
    expect(pruneState({ a: '2026-11-01', b: '2026-12-10' }, now)).toEqual({ b: '2026-12-10' });
  });

  it('validates per page, drops failures, submits canonical URLs and records state', async () => {
    const page = (canonical: string, extra = '') =>
      new Response(`<link rel="canonical" href="${canonical}">${extra}`, {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      });
    const fetcher = vi.fn(async (target: string, options?: RequestInit) => {
      if (target === `${CHECK}/sitemap.xml`)
        return new Response(
          '<sitemapindex><sitemap><loc>https://queer.guide/sitemap-news.xml?part=0</loc></sitemap></sitemapindex>',
        );
      if (target === `${CHECK}/sitemap-news.xml?part=0`)
        return new Response(
          urlset([
            ['https://queer.guide/news/good', '2026-12-13'],
            ['https://queer.guide/news/hidden', '2026-12-13'],
          ]),
        );
      if (target === `${CHECK}/${key}.txt`) return new Response(key);
      if (target === `${CHECK}/news/good`) return page('https://queer.guide/news/good');
      if (target === `${CHECK}/news/hidden`)
        return page('https://queer.guide/news/hidden', '<meta name="robots" content="noindex">');
      if (options?.method === 'POST') return new Response(null, { status: 200 });
      return new Response('unexpected', { status: 500 });
    });

    const result = await run({ key, checkOrigin: CHECK, fetcher, now });
    expect(result.summary).toMatchObject({ candidates: 2, valid: 1, submitted: 1, batches: 1 });
    expect(result.summary.rejected).toEqual({ 'Excluded page': 1 });
    const post = fetcher.mock.calls.find(([, o]) => o?.method === 'POST')!;
    expect(post[0]).toBe('https://api.indexnow.org/indexnow');
    const body = JSON.parse(post[1]!.body as string);
    expect(body.urlList).toEqual(['https://queer.guide/news/good']);
    expect(body.keyLocation).toBe(`https://queer.guide/${key}.txt`);
    expect(result.state).toEqual({ 'https://queer.guide/news/good': '2026-12-13' });
    // Never touches the custom domain directly (403 for Actions IPs).
    expect(fetcher.mock.calls.every(([t]) => !String(t).startsWith('https://queer.guide/'))).toBe(
      true,
    );
  });

  it('refuses to run for real without a valid key, but dry-runs without one', async () => {
    await expect(run({ key: undefined, fetcher: vi.fn(), now })).rejects.toThrow('IndexNow key');
    const fetcher = vi.fn(async () => new Response('<sitemapindex></sitemapindex>'));
    const result = await run({ key: undefined, dryRun: true, fetcher, now });
    expect(result.summary).toMatchObject({ submitted: 0, dry_run: true });
  });
});
