import { test, expect } from '@playwright/test';
import { REDUCED_MOTION } from './support/reducedMotion';

test.use(REDUCED_MOTION);

test.describe('glossary in navigation', () => {
  test.skip(({ isMobile }) => !!isMobile, 'desktop chrome');

  test('header carries a Knowledge tab that lands on /tags', async ({ page }) => {
    await page.goto('/');
    const tab = page.locator('header nav[aria-label="Primary"] a', { hasText: 'Knowledge' });
    await expect(tab).toBeVisible();
    await tab.click();
    await expect(page).toHaveURL(/\/tags$/);
    await expect(page.locator('main h1')).toBeVisible();
    // The active tab is marked and carries the pink track rule.
    const active = page.locator('header nav[aria-label="Primary"] a[aria-current="page"]');
    await expect(active).toHaveText('Knowledge');
    await expect(active.locator('span[aria-hidden]')).toHaveClass(/bg-track-pink/);
  });

  test('the 6-tab row never wraps at the narrowest desktop width', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 900 });
    await page.goto('/');
    const nav = page.locator('header nav[aria-label="Primary"]');
    await expect(nav).toBeVisible();
    const tabs = nav.locator('a');
    await expect(tabs).toHaveCount(6);
    // All tab tops must be equal — a wrapped row puts one on a second line.
    const tops = await tabs.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));
    expect(new Set(tops.map((t) => Math.round(t))).size).toBe(1);
  });

  test('footer keeps the glossary reachable from its compact Knowledge link', async ({ page }) => {
    await page.goto('/');
    const footer = page.locator('footer nav[aria-label="Footer navigation"]');
    const knowledge = footer.getByRole('link', { name: 'Knowledge' });
    // Deferred homepage sections can grow above the footer after the first scroll.
    await expect(async () => {
      await page.getByRole('contentinfo').scrollIntoViewIfNeeded();
      await expect(knowledge).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 15_000 });
    await expect(knowledge).toHaveAttribute('href', /\/tags$/);
    await knowledge.click();
    await expect(page).toHaveURL(/\/tags$/);
    await expect(page.locator('main h1')).toBeVisible();
  });
});

test.describe('glossary hover cards', () => {
  test.skip(({ isMobile }) => !!isMobile, 'hover is a pointer affordance');

  test('hovering a tag chip shows a definition card with an entry link', async ({ page }) => {
    await page.goto('/villages/chueca');
    const chip = page.locator('main a[data-tag-slug]').first();
    await expect(chip).toBeVisible({ timeout: 30_000 });
    await chip.scrollIntoViewIfNeeded();
    const hoverCard = page.locator('[data-radix-popper-content-wrapper]');
    // The village header can shift while the pointer waits for the hover delay.
    await expect.poll(async () => {
      if (!(await chip.evaluate((el) => el.matches(':hover')))) await chip.hover();
      return hoverCard.isVisible();
    }).toBe(true);
    await expect(hoverCard).toBeVisible();
    await expect(hoverCard.getByRole('link', { name: 'Read the entry' })).toBeVisible();

  });
});

