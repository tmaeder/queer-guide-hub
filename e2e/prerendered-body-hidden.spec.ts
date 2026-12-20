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
