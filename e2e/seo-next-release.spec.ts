import { test, expect } from '@playwright/test';
import { MARKETPLACE_DEPARTMENT_META, PUBLIC_CONTENT_LINKS } from '../src/lib/seoMeta';
import { waitForAppReady } from './support/appReady';

const bot = {
  'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
};

test('retired publisher audio keeps episode identity and points to official archive', async ({
  request,
  page,
}) => {
  const path =
    '/news/south-carolina-arts-commission-feeding-your-mitochondria-and-fun-nominal-brunch-6a7fc3b6';
  const publisher =
    'https://attitudespodcast.com/episode/ep-777-south-carolina-arts-commission-feeding-your-mitochondria-and-fun-nominal-brunch/';
  const response = await request.get(path, { headers: bot });
  expect(response.status()).toBe(200);
  const html = await response.text();
  expect(html).toContain('"@type":"PodcastEpisode"');
  expect(html).not.toContain('"@type":"NewsArticle"');
  expect(html).not.toContain('"@type":"AudioObject"');
  expect(html).not.toContain('https://media.transistor.fm/02b36145/3d7c68ce.mp3');
  expect(html).toContain(`href="${publisher}"`);
  expect(html).toContain('href="/podcasts/attitudes"');
  await page.goto(path);
  await waitForAppReady(page);
  await expect(
    page.getByText('Audio unavailable here. See the publisher for access.'),
  ).toBeVisible();
  await expect(page.locator(`a[href="${publisher}"]`).first()).toBeVisible();
  const ld = (await page.locator('script[type="application/ld+json"]').allTextContents()).join(
    '\n',
  );
  expect(ld).toContain('"PodcastEpisode"');
  expect(ld).not.toContain('"NewsArticle"');
  expect(ld).not.toContain('"AudioObject"');
});

test.describe('public crawl discovery follow-up', () => {
  test('travel HTML links destinations and neighborhoods', async ({ request }) => {
    const response = await request.get('/travel', { headers: bot });
    expect(response.status()).toBe(200);
    const html = await response.text();
    expect(html.match(/href="\/city\/[^"#?]+"/g)!.length).toBeGreaterThanOrEqual(12);
    expect(html).toContain('href="/villages/');
  });

  test('all public department HTML has distinct metadata and product links', async ({
    request,
  }) => {
    const sitemap = await (await request.get('/sitemap-static.xml')).text();
    for (const [path, meta] of Object.entries(MARKETPLACE_DEPARTMENT_META)) {
      const response = await request.get(path, { headers: bot });
      expect(response.status(), path).toBe(200);
      const html = await response.text();
      const escaped = meta.title.replace(/&/g, '&amp;');
      expect(html, path).toContain(`<title>${escaped}</title>`);
      expect(html, path).toContain(`rel="canonical" href="https://queer.guide${path}"`);
      expect(html, path).toContain('data-prerendered="hub-links"');
      expect(sitemap).toContain(`https://queer.guide${path}</loc>`);
    }
  });

  test('department metadata survives rendering', async ({ page }) => {
    const path = '/marketplace/category/apparel';
    await page.goto(path);
    await waitForAppReady(page);
    await expect(page).toHaveTitle(MARKETPLACE_DEPARTMENT_META[path].title);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      'content',
      MARKETPLACE_DEPARTMENT_META[path].description,
    );
  });

  test('news HTML includes attributed bounded excerpt and publication date', async ({
    request,
  }) => {
    const hub = await (await request.get('/news', { headers: bot })).text();
    const paths = [...hub.matchAll(/href="(\/news\/[^"/?#]+)"/g)].map((match) => match[1]);
    for (const path of [...new Set(paths)].slice(0, 10)) {
      const response = await request.get(path, { headers: bot });
      expect(response.status(), path).toBe(200);
      const html = await response.text();
      if (html.includes('"@type":"PodcastEpisode"')) {
        expect(html, path).toContain('Listen to this episode');
        continue;
      }
      expect(html, path).toContain('"@type":"NewsArticle"');
      expect(html, path).toContain('<h2>Excerpt');
      expect(html, path).toMatch(/<time datetime="[^"<]+">\d{4}-\d{2}-\d{2}<\/time>/);
      expect(html, path).toContain('Read the full article at');
      return;
    }
    throw new Error('No news article found among the first ten news hub links');
  });

  test('people hub and sitemap lead to a published public profile', async ({ request }) => {
    const hub = await (await request.get('/personalities', { headers: bot })).text();
    const path = hub.match(/href="(\/personalities\/[^"/?#]+)"/)![1];
    const sitemap = await (await request.get('/sitemap-personalities.xml')).text();
    expect(sitemap).toContain(`https://queer.guide${path}</loc>`);
    const response = await request.get(path, { headers: bot });
    expect(response.status()).toBe(200);
    const html = await response.text();
    expect(html).toContain('"@type":"Person"');
    expect(html).not.toContain('noindex,nofollow');
  });

  test('unknown and opt-in marketplace categories stay noindex', async ({ request }) => {
    for (const path of [
      '/marketplace/category/not-a-department',
      '/marketplace/category/intimacy',
    ]) {
      const html = await (await request.get(path, { headers: bot })).text();
      expect(html).toContain('noindex,nofollow');
    }
  });

  test('homepage exposes all public content sections in HTML and rendered navigation', async ({
    request,
    page,
  }) => {
    const html = await (await request.get('/', { headers: bot })).text();
    for (const { href } of PUBLIC_CONTENT_LINKS) expect(html).toContain(`href="${href}"`);
    await page.goto('/');
    const navigation = page.getByRole('navigation', { name: 'Browse', exact: true });
    for (const { href } of PUBLIC_CONTENT_LINKS) {
      await expect(navigation.locator(`a[href="${href}"]`)).toBeVisible();
    }
  });

  test('classified product links its published department before and after rendering', async ({
    request,
    page,
  }) => {
    const department = '/marketplace/category/apparel';
    const hub = await (await request.get(department, { headers: bot })).text();
    const paths = [...hub.matchAll(/href="(\/marketplace\/[^"/?#]+)"/g)]
      .map((match) => match[1])
      .filter((path) => !['/marketplace/categories', '/marketplace/brands'].includes(path));
    expect(paths.length).toBeGreaterThan(0);
    const response = await request.get(paths[0], { headers: bot });
    expect(response.status()).toBe(200);
    expect(await response.text()).toContain(`href="${department}"`);
    await page.goto(paths[0]);
    await expect(page.locator(`a[href="${department}"]`).first()).toBeVisible();
  });
});

test('identity sitemap excludes intentionally noindexed venue landings', async ({ request }) => {
  const sitemapResponse = await request.get('/sitemap-landings.xml');
  expect(sitemapResponse.status()).toBe(200);
  const xml = await sitemapResponse.text();
  for (const slug of ['trans-friendly', 'lesbian', 'non-binary-friendly', 'bipoc-led', 'sober']) {
    const path = `/spaces/${slug}`;
    const response = await request.get(path, { headers: bot });
    expect(response.status(), path).toBe(200);
    const html = await response.text();
    const excluded = /<meta name="robots" content="noindex[^"]*"/.test(html);
    expect(xml.includes(`https://queer.guide${path}</loc>`), path).toBe(!excluded);
  }
});
