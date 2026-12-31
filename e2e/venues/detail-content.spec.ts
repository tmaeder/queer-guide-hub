import {
  directoryRoute,
  directoryVenueSlugOverride,
} from '../../scripts/ci/directory-fixture-routes.mjs';
import { test, expect } from '@playwright/test';

// Venues audit Phase 7 (P1): detail page content rendering + website link.

async function pickVenueSlug(page: import('@playwright/test').Page): Promise<string> {
  const override = directoryVenueSlugOverride();
  if (override) return override;
  await page.goto('/venues', { waitUntil: 'domcontentloaded' });
  const card = page.locator('main a[href^="/venues/"]').first();
  await expect(card).toBeVisible({ timeout: 30_000 });
  const href = await card.getAttribute('href');
  expect(href).toMatch(/^\/venues\/[a-z0-9][a-z0-9-]+$/);
  return href!.split('/').at(-1)!;
}

test.describe('Venue detail — content blocks', () => {
  test('renders available content blocks without fabricating data', async ({ page }) => {
    const slug = await pickVenueSlug(page);

    await page.goto(`/venues/${slug}`);
    await page.waitForSelector('h1', { timeout: 30_000 });

    // At minimum the venue name renders.
    const name = await page.locator('h1').first().textContent();
    expect(name?.trim().length).toBeGreaterThan(0);

    // Detail sections render after the initial venue query, so wait for a
    // semantic content block instead of sampling visibility immediately after
    // the h1 appears. Sparse records can legitimately have only a map.
    const contentBlock = page
      .locator('h2:has-text("About"), h2:has-text("contact"), [role="region"][aria-label="Map"]')
      .first();
    await expect(contentBlock).toBeVisible({ timeout: 10_000 });
  });

  test('website link is a real <a> with target=_blank and nofollow', async ({ page }) => {
    const slug =
      directoryVenueSlugOverride() ||
      directoryRoute('/venues/scum-and-villainy-cantina').split('/').at(-1)!;
    await page.goto(`/venues/${slug}`);
    const website = page
      .locator('#location a[href^="http"]:not([href*="google.com"]):not([href*="instagram.com"])')
      .first();
    await expect(website).toBeVisible({ timeout: 30_000 });
    await expect(website).toHaveAttribute('target', '_blank');
    for (const token of ['noopener', 'noreferrer', 'nofollow'])
      await expect(website).toHaveAttribute('rel', new RegExp(`\\b${token}\\b`));
  });
});
