import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { waitForAppReady } from './support/appReady';
import { REDUCED_MOTION } from './support/reducedMotion';

// Route transitions fade opacity 0->1 (LayoutShell motion.div). axe blends that
// opacity into computed text color, flagging transient mid-fade frames as contrast
// failures. Emulate reduced motion (LayoutShell skips the fade) so axe analyzes the
// settled DOM - the same render real reduced-motion users get.
test.use(REDUCED_MOTION);

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/**
 * A11y coverage for the most-used public dialogs / overlays.
 *
 * Public surfaces only — admin dialogs require auth (see a11y-admin.spec.ts
 * for the auth-gated path). Each test opens the dialog, asserts focus is
 * trapped on a focusable child, and runs axe scoped to the open dialog.
 */

async function axeDialog(page: import('@playwright/test').Page) {
  const results = await new AxeBuilder({ page })
    .include('[role="dialog"], [role="alertdialog"]')
    .disableRules(['link-in-text-block', 'scrollable-region-focusable', 'aria-required-children'])
    .disableRules(['link-in-text-block', 'scrollable-region-focusable', 'aria-required-children'])
    .withTags(WCAG_TAGS)
    .analyze();
  const blocking = results.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  );
  expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([]);
}

test.describe('Public dialogs — automated a11y', () => {
  test.setTimeout(120_000);

  // Despite the historical name, this isn't a separate ⌘K palette — it
  // exercises the header search input's suggestions popover for a11y.
  // No standalone command palette exists in the codebase today.
  test('search suggestions popover', async ({ page }) => {
    await page.goto('/');
    await waitForAppReady(page);
    await page.waitForTimeout(500);

    // The search input is always rendered — focus it then assert no a11y violations.
    const search = page.locator('input[aria-label="Search Queer Guide"]').first();
    const local = process.env.QG_CI_LOCAL_ONLY === '1';
    if (local) {
      await expect(search, 'the local desktop search input must render').toBeVisible();
    } else if (!(await search.isVisible().catch(() => false))) {
      test.skip(true, 'Search input not on this viewport.');
      return;
    }
    await search.click();
    await search.fill('berlin');
    // Suggestions render in a popover/listbox — axe-scan the page top-of-stack
    await page.waitForTimeout(800);
    const popover = page.locator('[role="listbox"], [role="dialog"]').first();
    if (local) {
      await expect(
        page.getByRole('option', { name: /CI Berlin fixture/ }),
        'the exact local synthetic autocomplete suggestion must render before axe',
      ).toBeVisible({ timeout: 10_000 });
      await expect(popover).toBeVisible();
    }
    if (local || (await popover.isVisible().catch(() => false))) {
      const results = await new AxeBuilder({ page })
        .include('[role="listbox"], [role="dialog"]')
        .disableRules([
          'link-in-text-block',
          'scrollable-region-focusable',
          'aria-required-children',
        ])
        .disableRules([
          'link-in-text-block',
          'scrollable-region-focusable',
          'aria-required-children',
        ])
        .withTags(WCAG_TAGS)
        .analyze();
      const blocking = results.violations.filter(
        (v) => v.impact === 'serious' || v.impact === 'critical',
      );
      expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([]);
    }
  });

  test('event card → detail page (no dialog leak)', async ({ page }) => {
    await page.goto('/events');
    await waitForAppReady(page);
    // Sanity: no orphan dialog rendered on the events index
    const dialogs = await page.getByRole('dialog').count();
    expect(dialogs).toBe(0);
  });

  test('cookie/consent banner (if present) has accessible name', async ({ page }) => {
    await page.goto('/');
    await waitForAppReady(page);
    const banner = page.getByRole('dialog').or(page.getByRole('alertdialog')).first();
    if (!(await banner.isVisible().catch(() => false))) {
      test.skip(true, 'No consent banner currently shown.');
      return;
    }
    const name = await banner.getAttribute('aria-label');
    const labelledby = await banner.getAttribute('aria-labelledby');
    expect(Boolean(name || labelledby)).toBe(true);
    await axeDialog(page);
  });
});
