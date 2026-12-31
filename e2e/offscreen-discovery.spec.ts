import { test, expect } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });
for (const width of [390, 1365]) {
  test(`offscreen venue queries follow the reader at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const railRequests: string[] = [];
    page.on('request', (request) => {
      if (!request.url().includes('/rpc/rpc_venues_ranked')) return;
      const body = request.postDataJSON();
      if (body?.p_limit === 8) railRequests.push(body.p_sort);
    });
    // The hero requires HTTPS. Fulfil the synthetic URL from the local fixture.
    await page.route('https://rich.example.invalid/images/logo.png', (route) =>
      route.fulfill({ path: 'public/images/logo.png', contentType: 'image/png' }),
    );
    await page.goto('/venues');
    await expect(page.getByRole('region', { name: /featured venue/i })).toBeVisible();
    const recent = page.locator('[data-venue-rail="created_at"]');
    await expect(recent).toBeAttached();
    expect((await recent.boundingBox())!.y).toBeGreaterThan(844);
    expect(railRequests).toEqual([]);
    // A placeholder heading is insufficient: approaching must actually fetch
    // and render linked venue cards, without also starting the later rail.
    const editors = page.locator('[data-venue-rail="featured"]').last();
    // Loading the first rail can move its neighbors during scroll anchoring.
    // Remember whether the later rail entered the viewport at any point;
    // its position after the request is not its position when loading began.
    await editors.evaluate((element) => {
      const observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          element.setAttribute('data-entered-viewport', 'true');
          observer.disconnect();
        }
      });
      observer.observe(element);
    });
    await recent.scrollIntoViewIfNeeded();
    await expect.poll(() => railRequests.includes('created_at')).toBe(true);
    await expect(recent.locator('a[href^="/venues/"]').first()).toBeVisible();
    // A tall viewport can approach both neighboring rails at once.
    if (railRequests.includes('featured')) {
      await expect(editors).toHaveAttribute('data-entered-viewport', 'true');
    }
    // The previous rail can resize after its first link appears. Keep the
    // second rail in view through that reflow before asserting the request.
    await expect(async () => {
      await editors.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await expect(editors).toBeInViewport({ ratio: 0.25, timeout: 750 });
    }).toPass({ timeout: 5000 });
    await expect.poll(() => railRequests.includes('featured')).toBe(true);
    await expect(editors.locator('a[href^="/venues/"]').first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });
}
