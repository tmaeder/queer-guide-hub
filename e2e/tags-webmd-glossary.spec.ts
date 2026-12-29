import { assertCurrentTagSitemap } from './support/tagSitemap';
import { expect, test } from '@playwright/test';

const BOT_UA = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';

const CREATED = [
  'sexual-response-cycle',
  'refractory-period',
  'vulval-self-exam',
  'fear-of-intimacy',
  'fear-of-commitment',
  'possessiveness',
  'pde5-inhibitor',
] as const;

test.describe('WebMD glossary production pass', () => {
  test.describe.configure({ timeout: 60_000 });

  test('new concepts resolve and only reviewed articles are indexed', async ({ request }) => {
    const sitemapResponse = await request.get('/sitemap-tags.xml', {
      headers: { 'User-Agent': BOT_UA },
    });
    expect(sitemapResponse.status()).toBe(200);
    const sitemap = await sitemapResponse.text();
    await assertCurrentTagSitemap(request, sitemap);

    for (const slug of CREATED) {
      const response = await request.get(`/tags/${slug}`, {
        headers: { 'User-Agent': BOT_UA },
      });
      expect(response.status(), `/tags/${slug} should resolve`).toBe(200);
      const html = await response.text();
      const published = ['refractory-period', 'vulval-self-exam', 'fear-of-intimacy', 'fear-of-commitment'].includes(slug);
      expect(/<meta name="robots" content="[^"]*noindex/i.test(html), slug).toBe(!published);
      expect(sitemap.includes(`/tags/${slug}<`), slug).toBe(published);
      if (published) expect(html).toContain('<article>');
    }
  });

  test('a new concept renders its reviewed copy in the SPA', async ({ page }) => {
    await page.goto('/tags/sexual-response-cycle', { waitUntil: 'domcontentloaded' });
    await expect(
      page.getByRole('heading', { name: 'Sexual Response Cycle', exact: true }),
    ).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('main')).toContainText('it is not a standard a body has to meet', {
      timeout: 20_000,
    });
    await expect(page.locator('main')).toContainText('satisfying sex does not require orgasm');
  });

  test('existing glossary pages render the audited improvements', async ({ page }) => {
    await page.goto('/tags/sperm', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { level: 1, name: 'Sperm', exact: true })).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.locator('main')).toContainText('semen is the fluid that carries sperm', {
      timeout: 20_000,
    });

    await page.goto('/tags/sti', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { level: 1, name: 'STI', exact: true })).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.locator('main')).toContainText(
      /regular testing is the main way to find them|many have no symptoms, and testing and prevention depend on the infection/i,
    );
  });
});
