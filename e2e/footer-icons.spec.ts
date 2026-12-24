import { expect, test } from '@playwright/test';

for (const width of [1440, 390, 320]) {
  for (const theme of ['light', 'dark'] as const) {
    test(`footer icon contrast at ${width}px in ${theme} mode`, async ({ page }) => {
      await page.setViewportSize({ width, height: width > 768 ? 1000 : 844 });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.goto('/legal', { waitUntil: 'domcontentloaded' });
      const footer = page.locator('[data-site-footer]');
      await expect(footer).toBeVisible({ timeout: 60000 });
      const consent = page.getByRole('button', { name: 'Necessary Only', exact: true });
      if (
        await consent
          .waitFor({ state: 'visible', timeout: 8000 })
          .then(() => true)
          .catch(() => false)
      ) {
        await consent.click();
      }
      await page.keyboard.press('End');
      await footer.scrollIntoViewIfNeeded();
      await footer.getByRole('button', { name: 'Toggle theme' }).click();
      // By keyboard, not pointer: at 390px the fixed bottom dock can sit over
      // the opened menu, and a pointer click then retries its hit-test until
      // the 30s timeout (the 2026-11-08 nightly failure, menu open on screen).
      const item = page.getByRole('menuitem', {
        name: theme === 'dark' ? 'Dark' : 'Light',
        exact: true,
      });
      await item.focus();
      await item.press('Enter');
      await expect(page.locator('html')).toHaveClass(new RegExp(`\\b${theme}\\b`));

      const destinations = footer.locator('.footer-destination');
      await expect(destinations).toHaveCount(7);
      if (width < 768) {
        // Phones: the dock's Browse sheet owns the sections, so the footer
        // drops its destination row and keeps safety and settings.
        for (const link of await destinations.all()) await expect(link).toBeHidden();
        for (const name of ['Report', 'Crisis support', 'Privacy']) {
          await expect(footer.getByRole('link', { name, exact: true })).toBeVisible();
        }
        await expect(footer.getByRole('combobox', { name: 'Select language' })).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
        return;
      }
      for (const link of await destinations.all()) {
        await link.click({ trial: true });
        const contrast = await link.locator('.footer-destination-icon').evaluate((badge) => {
          const luminance = (color: string) => {
            const channels = color
              .match(/[\d.]+/g)!
              .slice(0, 3)
              .map(Number)
              .map((value) => {
                const channel = value / 255;
                return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
              });
            return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
          };
          let surface: Element | null = badge;
          while (
            surface &&
            /rgba\(.*,\s*0\)|transparent/.test(getComputedStyle(surface).backgroundColor)
          ) {
            surface = surface.parentElement;
          }
          const ground = luminance(getComputedStyle(surface ?? document.body).backgroundColor);
          return [...badge.querySelectorAll('path[stroke="currentColor"]')].map((path) => {
            const outline = luminance(getComputedStyle(path).color);
            return (Math.max(outline, ground) + 0.05) / (Math.min(outline, ground) + 0.05);
          });
        });
        expect(contrast.length, await link.innerText()).toBeGreaterThan(0);
        expect(Math.min(...contrast), await link.innerText()).toBeGreaterThanOrEqual(3);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      if (process.env.FOOTER_ICON_SCREENSHOTS) {
        await page.keyboard.press('End');
        await footer.scrollIntoViewIfNeeded();
        await footer.screenshot({
          path: `${process.env.FOOTER_ICON_SCREENSHOTS}/${width}-${theme}.png`,
          animations: 'disabled',
        });
      }
    });
  }
}
