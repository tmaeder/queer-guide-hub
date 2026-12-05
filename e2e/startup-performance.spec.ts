import { expect, test } from '@playwright/test';
import { MARKED_DEFAULT_UA } from './support/e2eUserAgent';

test.use({ storageState: { cookies: [], origins: [] }, serviceWorkers: 'block' });

test('mobile dock loads menus on demand and restores keyboard focus', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const scripts: string[] = [];
  page.on('request', (request) => {
    if (request.resourceType() === 'script') scripts.push(request.url());
  });
  await page.goto('/marketplace/category/apparel');
  await expect(page.locator('main h1')).toBeVisible();
  expect(scripts.filter((url) => /\/(MobileNavSheet|MobileHubSheet)-/.test(url))).toEqual([]);
  for (const name of ['Browse', 'Hub']) {
    const trigger = page
      .locator('nav[aria-label="Navigation"]')
      .getByRole('link', { name, exact: true });
    await trigger.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(trigger).toBeFocused();
  }
});

test('desktop sign-in loads on demand without blocking public content', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  const scripts: string[] = [];
  page.on('request', (request) => {
    if (request.resourceType() === 'script') scripts.push(request.url());
  });
  await page.goto('/marketplace/category/apparel');
  await expect(page.locator('main h1')).toBeVisible();
  expect(scripts.filter((url) => /\/AuthDialog-/.test(url))).toEqual([]);
  const trigger = page
    .locator('header')
    .getByRole('button', { name: /^sign in$/i })
    .first();
  await trigger.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(trigger).toBeFocused();
});

for (const width of [390, 1280]) {
  for (const path of ['/marketplace/category/apparel', '/marketplace/:product', '/travel']) {
    test(`startup image and layout budgets: ${path} at ${width}px`, async ({
      page,
      browser,
      baseURL,
    }, testInfo) => {
      let landingPath = path;
      if (path === '/marketplace/:product') {
        const discovery = await browser.newPage({
          baseURL,
          userAgent: MARKED_DEFAULT_UA,
          serviceWorkers: 'block',
          storageState: { cookies: [], origins: [] },
        });
        try {
          await discovery.goto('/marketplace/category/apparel');
          const cards = discovery
            .locator('main a[href^="/marketplace/"]')
            .filter({ has: discovery.locator('img') });
          await expect(cards.first()).toBeVisible();
          const paths = await cards.evaluateAll((links) =>
            links
              .map((link) => link.getAttribute('href'))
              .filter((href): href is string =>
                Boolean(href && /^\/marketplace\/[^/?]+$/.test(href)),
              ),
          );
          expect(paths.length).toBeGreaterThan(0);
          landingPath = paths[0];
        } finally {
          await discovery.close();
        }
      }
      await page.setViewportSize({ width, height: 844 });
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Network.enable');
      const imageRequests = new Set<string>();
      const bytes: number[] = [];
      const errors: number[] = [];
      page.on('response', (response) => {
        if (response.status() >= 500) errors.push(response.status());
      });
      cdp.on('Network.requestWillBeSent', (event) => {
        if (event.type === 'Image') imageRequests.add(event.requestId);
      });
      cdp.on('Network.loadingFinished', (event) => {
        if (imageRequests.has(event.requestId)) bytes.push(event.encodedDataLength);
      });
      await page.addInitScript(() => {
        (window as unknown as { startupCls: number }).startupCls = 0;
        (window as unknown as { startupLcp: number }).startupLcp = 0;
        new PerformanceObserver((list) => {
          const last = list.getEntries().at(-1);
          if (last) (window as unknown as { startupLcp: number }).startupLcp = last.startTime;
        }).observe({ type: 'largest-contentful-paint', buffered: true });
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries() as (PerformanceEntry & {
            hadRecentInput: boolean;
            value: number;
          })[]) {
            if (!entry.hadRecentInput)
              (window as unknown as { startupCls: number }).startupCls += entry.value;
          }
        }).observe({ type: 'layout-shift', buffered: true });
      });
      await page.goto(landingPath);
      await expect(page.locator('main h1').first()).toBeVisible();
      if (path === '/travel')
        await expect(page.getByTestId('travel-cover-story')).toBeVisible({ timeout: 20000 });
      await expect(page.locator('main img').first()).toBeVisible();
      await expect
        .poll(
          () =>
            page.locator('main img').evaluateAll((images) =>
              images
                .filter((image) => {
                  const r = image.getBoundingClientRect();
                  let left = Math.max(0, r.left),
                    right = Math.min(innerWidth, r.right);
                  let top = Math.max(0, r.top),
                    bottom = Math.min(innerHeight, r.bottom);
                  for (let parent = image.parentElement; parent; parent = parent.parentElement) {
                    if (
                      parent instanceof HTMLDetailsElement &&
                      !parent.open &&
                      !parent.querySelector(':scope > summary')?.contains(image)
                    )
                      return false;
                    const style = getComputedStyle(parent),
                      bounds = parent.getBoundingClientRect();
                    if (/hidden|auto|scroll|clip/.test(style.overflowX)) {
                      left = Math.max(left, bounds.left);
                      right = Math.min(right, bounds.right);
                    }
                    if (/hidden|auto|scroll|clip/.test(style.overflowY)) {
                      top = Math.max(top, bounds.top);
                      bottom = Math.min(bottom, bounds.bottom);
                    }
                  }
                  return (
                    right > left && bottom > top && getComputedStyle(image).visibility !== 'hidden'
                  );
                })
                .every(
                  (image) =>
                    (image as HTMLImageElement).complete &&
                    (image as HTMLImageElement).naturalWidth > 0,
                ),
            ),
          { timeout: 20000 },
        )
        .toBe(true);
      await page.waitForTimeout(800);
      const cls = await page.evaluate(
        () => (window as unknown as { startupCls: number }).startupCls,
      );
      const snapshot = {
        cls,
        lcpMs: await page.evaluate(() => (window as unknown as { startupLcp: number }).startupLcp),
        imageBytes: bytes.reduce((sum, value) => sum + value, 0),
        largestImageBytes: Math.max(0, ...bytes),
      };
      const routePrefix = path.includes('/category/')
        ? 'MarketplaceCategory-'
        : path.startsWith('/marketplace/')
          ? 'MarketplaceItemDetail-'
          : 'Travel-';
      const starts = await page.evaluate((prefix) => {
        const resources = performance.getEntriesByType('resource');
        return {
          route: resources.find((entry) => entry.name.includes(`/assets/js/${prefix}`))?.startTime,
          branding: resources.find((entry) => entry.name.includes('/rest/v1/site_branding'))
            ?.startTime,
        };
      }, routePrefix);
      expect(starts.route).toBeDefined();
      expect(starts.branding).toBeDefined();
      expect(starts.route!).toBeLessThanOrEqual(starts.branding!);
      await testInfo.attach('startup-budgets', {
        body: JSON.stringify(snapshot),
        contentType: 'application/json',
      });
      expect(errors).toEqual([]);
      // Travel's initial viewport may be text and inline SVG only. Keeping its
      // offscreen photos unfetched is valid; both Shop routes must exercise bytes.
      if (path !== '/travel') expect(bytes.length).toBeGreaterThan(0);
      expect(snapshot.largestImageBytes).toBeLessThan(350 * 1024);
      expect(snapshot.imageBytes).toBeLessThan(1536 * 1024);
      expect(cls).toBeLessThan(0.05);
      expect(snapshot.lcpMs).toBeGreaterThan(0);
      expect(snapshot.lcpMs).toBeLessThan(6000);
    });
  }
}
