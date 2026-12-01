import { test, expect } from '@playwright/test';
import { MARKETPLACE_DEPARTMENT_META } from '../src/lib/seoMeta';
import { waitForAppReady } from './support/appReady';

const bot = {
  'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
};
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
    const path = hub.match(/href="(\/news\/[^"/?#]+)"/)![1];
    const response = await request.get(path, { headers: bot });
    expect(response.status()).toBe(200);
    const html = await response.text();
    expect(html).toContain('<h2>Excerpt');
    expect(html).toMatch(/<time datetime="[^"<]+">\d{4}-\d{2}-\d{2}<\/time>/);
    expect(html).toContain('Read the full article at');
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
});
