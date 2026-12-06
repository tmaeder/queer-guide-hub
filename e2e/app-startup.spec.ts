import { test, expect } from '@playwright/test';

test('cold homepage startup initializes shared exports before loading routes', async ({ browser, baseURL, userAgent }) => {
  test.setTimeout(90_000);
  for (let attempt = 0; attempt < 10; attempt++) {
    const context = await browser.newContext({
      storageState: { cookies: [], origins: [] },
      userAgent,
      locale: 'en-GB',
    });
    try {
      await context.addInitScript(() => {
        const state = window as Window & { startupErrors: string[] };
        state.startupErrors = [];
        window.addEventListener('vite:preloadError', (event) => {
          state.startupErrors.push(String((event as Event & { payload?: Error }).payload?.message));
        });
      });
      const page = await context.newPage();
      const recoveries: string[] = [];
      page.on('framenavigated', (frame) => {
        if (frame === page.mainFrame() && new URL(frame.url()).searchParams.has('__fresh'))
          recoveries.push(frame.url());
      });
      await page.goto(baseURL || 'https://queer.guide', { waitUntil: 'domcontentloaded' });
      // The server's introductory HTML is not proof that React booted.
      await expect(page.getByRole('button', { name: 'Search', exact: true })).toBeVisible({ timeout: 15_000 });
      expect(await page.evaluate(() => (window as Window & { startupErrors: string[] }).startupErrors)).toEqual([]);
      expect(recoveries, `Cold start ${attempt + 1} needed recovery`).toEqual([]);
    } finally {
      await context.close();
    }
  }
});
