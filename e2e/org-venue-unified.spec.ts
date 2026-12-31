import { directoryRoute, directoryName } from '../scripts/ci/directory-fixture-routes.mjs';
import { test, expect } from '@playwright/test';

/**
 * Organisation and venue pages share one layout, say what they are, and show
 * the website exactly once. Queerbooks is an organisation (venue + seller) that
 * also runs a venue, so both pages must identify their own kind and link to the
 * counterpart. (Was DeMask until its venue went behind the directory evidence
 * hold, which serves signed-out visitors a 404; the pair must be publicly visible.)
 */
const ORG = '/organizations/queerbooks-location-f8a52dfd-23ea-4a6d-80dd-32b847f39f40';
const VENUE = '/venues/queerbooks';
const PAGES = [
  {
    path: directoryRoute(ORG),
    other: directoryRoute(VENUE),
    ownChip: false,
  },
  {
    path: directoryRoute(VENUE),
    other: directoryRoute(ORG),
    ownChip: true,
  },
];

for (const { path, other, ownChip } of PAGES) {
  test(`${path}: one layout, linked counterpart, website once`, async ({ page }) => {
    await page.goto(path);
    await page.locator('article h1').first().waitFor({ state: 'visible', timeout: 30_000 });

    // Both use the sidebar-free shell with reachable section navigation.
    await expect(page.getByTestId('single-rail')).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: 'Sections', exact: true })).toBeVisible();

    const chips = page.getByTestId('entity-kind-chips');
    await expect(chips.locator('[data-kind="venue"]')).toBeVisible();
    if (ownChip) await expect(chips.locator('[data-kind="organization"]')).toBeVisible();
    else
      await expect(
        page.getByRole('article').getByRole('img', { name: 'Organization', exact: true }).first(),
      ).toBeVisible();
    await expect(chips.locator(`a[href$="${other}"]`)).toHaveCount(1);

    // Absolute hrefs only: product cards link to /marketplace/merchants/<domain>,
    // which is an internal page, not the website.
    // Positive control first: the contact section rendered at all, or "one
    // link" below is equally true of a page that shows none.
    await expect(page.locator('#location')).toBeVisible();
    // Match the website's HOST, not a substring: the Instagram link
    // instagram.com/queerbooks.ch contains the domain too.
    const site = directoryName('queerbooks.ch');
    const websiteLinks = page.locator(`a[href*="//${site}"], a[href*="//www.${site}"]`);
    await expect(websiteLinks).toHaveCount(1);
    await expect(websiteLinks.first()).toHaveAttribute('rel', /nofollow/);
  });
}
