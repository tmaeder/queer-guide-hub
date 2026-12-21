import { expect, test } from '@playwright/test';

/**
 * The edge middleware injects a plain-HTML copy of public pages into #root for
 * humans as well as crawlers (functions/_lib/routeBody.ts, detail.ts). It used
 * to paint as bare unstyled text until React replaced it (#5442), so it was
 * hidden. Since 2026-12-19 (text-first paint, docs/perf/2026-12-19-first-load.md)
 * the page's heading and lead paragraph are shown, styled, under a placeholder
 * header; everything else in that body — the crawler link lists — stays hidden.
 *
 * Asserted with JavaScript OFF, so a pass cannot come from React having already
 * swapped the body out. (The file name predates the change; the contract it
 * guards — never bare text — is the same.)
 */
test.describe('edge-rendered body paints as a styled heading, never as bare text', () => {
  test.use({ javaScriptEnabled: false });

  for (const path of ['/marketplace', '/events']) {
    test(`${path} shows its heading and lead, and hides the crawler lists`, async ({ page }) => {
      await page.goto(path, { waitUntil: 'load' });
      const body = page.locator('#root > main[data-prerendered]');
      await expect(body).toHaveCount(1);
      await expect(body).toHaveCSS('position', 'fixed');

      const heading = body.locator('article > h1');
      await expect(heading).toBeVisible();
      // Styled, not bare: the display face, as the app's own headings.
      expect(await heading.evaluate((h) => getComputedStyle(h).fontFamily)).toMatch(/Anton/);
      await expect(body.locator('article > p').first()).toBeVisible();

      // Positive control for the hidden half: the lists are still SERVED
      // (crawlers and agents need them), so "hidden" is a property of the CSS.
      const lists = body.locator('nav, section, ul');
      expect(await lists.count()).toBeGreaterThan(0);
      for (const list of await lists.all()) await expect(list).toBeHidden();
    });
  }
});

test.describe('/venues edge preview keeps its line breaks on a slow font load', () => {
  test.use({ javaScriptEnabled: false, serviceWorkers: 'block' });

  for (const width of [320, 414]) {
    test(`keeps the heading and intro in place at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      const fonts = ['anton-latin-wght-normal.woff2', 'dm-sans-latin-wght-normal.woff2'];
      const requested = new Set<string>();
      let releaseFonts!: () => void;
      const delayed = new Promise<void>((resolve) => {
        releaseFonts = resolve;
      });
      await page.route(/\/(anton|dm-sans)-latin-wght-normal\.woff2$/, async (route) => {
        requested.add(new URL(route.request().url()).pathname.split('/').pop()!);
        await delayed;
        await route.continue();
      });

      try {
        await page.goto('/venues', { waitUntil: 'domcontentloaded' });
        const article = page.locator('#root > main[data-prerendered] > article');
        await expect(article.locator('h1')).toContainText('LGBTQ+ venues');
        await expect(article.locator('p').first()).toBeVisible();
        await expect.poll(() => [...requested].sort()).toEqual(fonts);

        const layout = () =>
          article.evaluate((element) =>
            ['h1', 'p'].map((selector) => {
              const child = element.querySelector(selector)!;
              const walker = document.createTreeWalker(child, NodeFilter.SHOW_TEXT);
              const lines = new Map<number, string>();
              const range = document.createRange();
              while (walker.nextNode()) {
                const node = walker.currentNode;
                for (let i = 0; i < node.textContent!.length; i++) {
                  range.setStart(node, i);
                  range.setEnd(node, i + 1);
                  const { top, width } = range.getBoundingClientRect();
                  if (width) lines.set(top, (lines.get(top) ?? '') + node.textContent![i]);
                }
              }
              const { top, height } = child.getBoundingClientRect();
              return { top, height, lines: [...lines.values()] };
            }),
          );

        // Leave the browser enough time to paint the fallback. Fonts stay
        // blocked until after both text boxes have been measured.
        await page.waitForTimeout(200);
        const before = await layout();
        const responses = fonts.map((font) =>
          page.waitForResponse((response) => response.url().endsWith('/' + font) && response.ok()),
        );
        releaseFonts();
        await Promise.all(responses.map(async (response) => (await response).finished()));
        await page.evaluate(() => document.fonts.ready);
        expect(await layout()).toEqual(before);
      } finally {
        releaseFonts();
      }
    });
  }
});
