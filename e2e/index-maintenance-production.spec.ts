import { test, expect, type Page } from '@playwright/test';

// Real production navigation and data reads. No mocked responses or user-data writes.
const main = (page: Page) => page.locator('#main-content');
const errors = new WeakMap<Page, string[]>();
const consentHandled = new WeakSet<Page>();

async function ready(page: Page, path: string) {
  const response = await page.goto(path, { waitUntil: 'domcontentloaded' });
  expect(response?.status(), path).toBeLessThan(400);
  await expect(main(page).getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 30_000 });
  if (!consentHandled.has(page)) {
    const banner = page.getByRole('region', { name: 'Cookie settings', exact: true });
    await expect(banner).toBeVisible({ timeout: 15_000 });
    await banner.getByRole('button', { name: /^necessary only$/i }).click();
    await expect(banner).toBeHidden();
    consentHandled.add(page);
  }
}

test.beforeEach(async ({ page }) => {
  const failures: string[] = [];
  errors.set(page, failures);
  page.on('pageerror', error => failures.push(error.message));
  page.on('response', response => {
    const url = new URL(response.url());
    const dataEndpoint = /\/api\/|\/rest\/v1\/|\/functions\/v1\//.test(url.pathname);
    const ours = url.hostname.endsWith('queer.guide') || url.hostname.endsWith('supabase.co');
    if (response.status() >= 500 && dataEndpoint && ours) {
      failures.push(response.status() + ' ' + url.origin + url.pathname);
    }
  });
});

test.afterEach(async ({ page }, info) => {
  await info.attach('production-page', {
    body: await page.screenshot({ fullPage: false, animations: 'disabled', timeout: 10_000 }),
    contentType: 'image/png',
  });
  expect(errors.get(page), 'Unhandled JS errors or first-party data API failures').toEqual([]);
});

test('home to going out to venue detail', async ({ page }) => {
  await ready(page, '/');
  await page.getByRole('banner').getByRole('link', { name: 'Going out', exact: true }).click();
  await expect(main(page).getByRole('heading', { level: 1 }).first()).toHaveText(/going out/i);
  const venue = main(page).locator('a[href^="/venues/"]').first();
  await expect(venue).toBeVisible({ timeout: 30_000 });
  const href = await venue.getAttribute('href');
  await venue.click({ position: { x: 16, y: 16 } });
  await expect(page).toHaveURL(new RegExp(href!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:\\?|$)'));
  await expect(main(page).getByRole('heading', { level: 1 }).first()).toBeVisible();
  await expect(main(page)).not.toContainText(/page not found|no stop here/i);
});

test('glossary search, display mode and term detail', async ({ page }) => {
  await ready(page, '/tags');
  const search = page.getByRole('searchbox', { name: /search the glossary/i });
  await expect(search).toBeVisible({ timeout: 30_000 });
  await search.fill('lesbian');
  await expect(page).toHaveURL(/q=lesbian/);
  await page.getByRole('tab', { name: 'List', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'List', selected: true, exact: true })).toBeVisible();
  const term = main(page).locator('a[href="/tags/lesbian"]').first();
  await expect(term).toBeVisible({ timeout: 30_000 });
  await term.click();
  await expect(main(page).getByRole('heading', { level: 1 }).first()).toHaveText(/^lesbian$/i);
});

test('marketplace search to product detail', async ({ page }) => {
  await ready(page, '/marketplace');
  const search = page.getByRole('combobox', { name: 'Search products and services', exact: true });
  await expect(search).toBeVisible({ timeout: 30_000 });
  await search.fill('rainbow');
  await search.press('Enter');
  const product = main(page)
    .locator('a[href^="/marketplace/"]:not([href*="/brands"]):not([href*="/categories"])')
    .filter({ hasText: /rainbow/i }).first();
  await expect(product).toBeVisible({ timeout: 30_000 });
  await product.click();
  await expect(main(page).getByRole('heading', { level: 1 }).first()).toContainText(/rainbow/i);
});

test('global search to venue detail', async ({ page }) => {
  await ready(page, '/search?q=berlin');
  const result = main(page).locator('a[href^="/venues/"]').first();
  await expect(result).toBeVisible({ timeout: 30_000 });
  await result.click({ position: { x: 16, y: 16 } });
  await expect(page).toHaveURL(/\/venues\//);
  await expect(main(page).getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 30_000 });
  await expect(main(page)).not.toContainText(/page not found|no stop here/i);
});

test('country and city detail load real geography data', async ({ page }) => {
  await ready(page, '/country/germany');
  await expect(main(page).getByRole('heading', { level: 1 }).first()).toContainText('Germany');
  await ready(page, '/city/berlin');
  await expect(main(page).getByRole('heading', { level: 1 }).first()).toHaveText('Berlin');
  await expect(main(page)).toContainText('Europe/Berlin', { timeout: 30_000 });
  await expect(main(page).locator('a[href^="/villages/"]').first()).toBeVisible({ timeout: 30_000 });
});

test('news listing to article detail', async ({ page }) => {
  await ready(page, '/news');
  const article = main(page).locator('a[href^="/news/"]:not([href*="/authors/"]):not([href*="/sources/"])').first();
  await expect(article).toBeVisible({ timeout: 30_000 });
  await article.click();
  await expect(page).toHaveURL(/\/news\//);
  await expect(main(page).getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 30_000 });
  await expect(main(page)).not.toContainText(/page not found|no stop here/i);
});

test('signed-out readers cannot enter the admin area', async ({ page }) => {
  await page.goto('/admin', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/auth(?:\?|$)/, { timeout: 30_000 });
  await expect(page.locator('input[type="email"]').first()).toBeVisible();
});
