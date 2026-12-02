import { test, expect as playwrightExpect } from '@playwright/test';
import { HUB_META } from '../src/lib/seoMeta';
import { waitForAppReady } from './support/appReady';

const expect = playwrightExpect.configure({ timeout: 30_000 });

test.describe('SEO discovery regressions', () => {
  test.setTimeout(60_000);

  for (const [path, meta] of Object.entries(HUB_META)) {
    test(`${path} keeps search metadata after JavaScript renders`, async ({ page }) => {
      await page.goto(path);
      await waitForAppReady(page);
      await expect(page.locator('h1').first()).toBeVisible();
      await expect(page).toHaveTitle(meta.title);
      await expect(page.locator('meta[name="description"]')).toHaveAttribute(
        'content',
        meta.description,
      );
    });
  }

  test('news topics use existing glossary URLs', async ({ page, request }) => {
    await page.goto(
      '/news/elton-john-impact-awards-announced-recognizing-lgbtq-trailblazers-7f320b85',
    );
    const topics = page
      .locator('[data-slot="card"]')
      .filter({ has: page.getByRole('heading', { name: 'Topics', exact: true }) });
    await expect(topics.locator('a[href="/tags/lgbt"]')).toBeVisible();
    await expect(topics.locator('a[href="/tags/lgbtq"]')).toBeVisible();
    await expect(topics.locator('a[href="/tags/awards"]')).toBeVisible();
    for (const href of await topics
      .locator('a')
      .evaluateAll((links) => links.map((a) => a.getAttribute('href')!))) {
      expect((await request.get(href)).status(), href).toBe(200);
    }
  });

  test('personality nationality and profession have working destinations', async ({
    page,
    request,
  }) => {
    await page.goto('/personalities/pink-chadora');
    await expect(page.locator('a[href="/country/spain"]')).toBeVisible();
    await expect(page.locator('a[href="/personalities?profession=Drag%20queen"]')).toBeVisible();
    expect((await request.get('/country/spain')).status()).toBe(200);
  });

  test('Berlin recommends published destinations', async ({ page, request }) => {
    await page.goto('/city/berlin');
    await page.locator('details#city-nearby > summary').click();
    const recommendations = page.getByText('You might also like', { exact: true }).locator('../..');
    await recommendations.scrollIntoViewIfNeeded();
    await expect(recommendations.locator('a[href*="/city/"]').first()).toBeVisible();
    const hrefs = await recommendations
      .locator('a[href*="/city/"]')
      .evaluateAll((links) => links.map((a) => a.getAttribute('href')!));
    expect(hrefs.length).toBeGreaterThan(0);
    for (const href of hrefs) {
      expect(href).not.toContain('/tmp-');
      expect((await request.get(href)).status(), href).toBe(200);
    }
  });

  test('maker search description uses its biography', async ({ page }) => {
    await page.goto('/marketplace/brands/jay-bell');
    await expect(page.locator('h1')).toHaveText('Jay Bell');
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      'content',
      /^Jay Bell is a novelist/,
    );
  });
});
