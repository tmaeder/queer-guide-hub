import { test, expect } from '@playwright/test';
import { loadHomeContent } from './support/homeContent';

// The document must already be styled before the application can execute.
// On Pages this also verifies that the existing nonce middleware admits the
// inlined stylesheet; the built Vite preview exercises the same CSS output.
test.use({
  javaScriptEnabled: false,
  storageState: { cookies: [], origins: [] },
  serviceWorkers: 'block',
});

for (const route of ['/', '/news', '/de']) {
  test(`document styles work without application JavaScript on ${route}`, async ({ page }) => {
    const failedAssets: string[] = [];
    const stylesheets: string[] = [];
    const styleErrors: string[] = [];
    page.on('response', (response) => {
      if (response.status() >= 400 && /\/(?:assets|fonts)\//.test(response.url()))
        failedAssets.push(response.url());
    });
    page.on('request', (request) => {
      if (request.resourceType() === 'stylesheet') stylesheets.push(request.url());
    });
    page.on('console', (message) => {
      if (/Refused to apply.*style/i.test(message.text())) styleErrors.push(message.text());
    });
    await page.goto(route);
    await expect(page.locator('style[data-inlined-entry-css]')).toHaveCount(1);
    await expect(page.locator('body')).toHaveCSS('font-family', /Space Grotesk/);
    expect(stylesheets.filter((url) => /\/assets\/css\/index-[^/]+\.css/.test(url))).toEqual([]);
    expect(failedAssets).toEqual([]);
    expect(styleErrors).toEqual([]);
  });
}

test.describe('stylesheet reuse after app startup', () => {
  test.use({ javaScriptEnabled: true, viewport: { width: 412, height: 844 } });

  test('entry CSS is not fetched again when deferred content and another route load', async ({
    page,
  }) => {
    const entryStylesheets: string[] = [];
    let documents = 0;
    page.on('request', (request) => {
      if (
        request.resourceType() === 'stylesheet' &&
        /\/assets\/css\/index-[^/]+\.css/.test(request.url())
      )
        entryStylesheets.push(request.url());
      if (request.resourceType() === 'document') documents++;
    });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Find queer places and events',
    );
    await loadHomeContent(page);
    // A client-side navigation to a separately chunked route. (The intent map's
    // /search link used here was removed with the map in 52e24db6d.)
    await page.locator('.subway-hero a[href="/events"]').click();
    await expect(page).toHaveURL(/\/events(?:\?|$)/);
    await expect(page.locator('main')).toBeVisible();
    expect(documents).toBe(1);
    expect(entryStylesheets).toEqual([]);
  });
  // #5442 hid the edge-rendered body (`#root > [data-prerendered]`) because it
  // painted as bare unstyled text. Since 2026-12-19 (text-first paint) its
  // heading and lead paragraph are painted, styled, while the app graph is
  // pending, and the app removes them once the route has drawn its own heading
  // (src/utils/edgePreview.ts). The crawler link lists stay unpainted.
  test('public introduction is painted as a heading while the application graph is pending, then replaced', async ({
    page,
    baseURL,
  }) => {
    test.skip(
      Boolean(baseURL && new URL(baseURL).hostname === '127.0.0.1'),
      'Static Vite preview has no Pages introductory content',
    );
    let release!: () => void;
    let requested = false;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(/\/assets\/js\/app-bootstrap-[^/]+\.js$/, async (route) => {
      requested = true;
      await gate;
      await route.continue();
    });
    try {
      await page.goto('/', { waitUntil: 'domcontentloaded' });
      await expect.poll(() => requested).toBe(true);
      const introduction = page.locator('main[data-prerendered]');
      await expect(introduction.locator('article > h1')).toBeVisible();
      await expect(introduction.locator('article > h1')).toHaveText(/Queer Guide/);
      // The crawler links are served but not painted.
      await expect(introduction.locator('a[href="/news"]')).toHaveCount(1);
      await expect(introduction.locator('a[href="/news"]')).toBeHidden();
      release();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        'Find queer places and events',
      );
      await expect(page.locator('main[data-prerendered], [data-edge-preview]')).toHaveCount(0);
    } finally {
      release();
    }
  });
  for (const [path, chunk] of [
    ['/cities', 'Cities'],
    ['/de/cities', 'Cities'],
    ['/venues', 'Venues'],
    ['/events', 'Events'],
    ['/travel', 'Travel'],
    ['/news', 'News'],
    ['/about', 'About'],
    ['/de/about', 'About'],
  ]) {
    test(`public route keeps its footer below the viewport while code is pending on ${path}`, async ({
      page,
    }) => {
      let release!: () => void;
      let requested = false;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route(new RegExp('/assets/js/' + chunk + '-[^/]+\\.js$'), async (route) => {
        requested = true;
        await gate;
        await route.continue();
      });
      try {
        await page.goto(path, { waitUntil: 'domcontentloaded' });
        await expect.poll(() => requested).toBe(true);
        const footer = page.locator('[data-site-footer]');
        await expect(footer).toBeAttached();
        const bounds = await footer.boundingBox();
        expect(bounds).not.toBeNull();
        expect(bounds!.y).toBeGreaterThanOrEqual(page.viewportSize()!.height);
        release();
        await expect(page.locator('main#main-content h1')).toBeVisible();
      } finally {
        release();
      }
    });
  }
});

test.describe('Footer viewport activation', () => {
  test.use({ javaScriptEnabled: true });
  test('public footer mounts its contents when the reader reaches its landmark', async ({
    page,
  }) => {
    await page.goto('/about');
    await expect(page.locator('main#main-content h1')).toBeVisible();
    const footer = page.locator('[data-site-footer]');
    await expect(footer).toBeAttached();
    await expect(footer.getByRole('link', { name: 'Privacy', exact: true })).toHaveCount(0);
    await footer.scrollIntoViewIfNeeded();
    await expect(footer.getByRole('link', { name: 'Privacy', exact: true })).toBeVisible();
    await expect(footer.getByRole('combobox', { name: 'Select language' })).toBeVisible();
  });
});
