import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { gotoReady } from './support/appReady';
import { REDUCED_MOTION } from './support/reducedMotion';

// Read-only release coverage for /tags. Always a fresh signed-out context, even
// when the workflow also authenticates its admin fixture for other spec files.
//
// Rewritten 2026-12-24 for the Knowledge hub. Two surfaces live at /tags:
//   - the HUB (bare /tags): h1 "Knowledge", a "Search Knowledge" form and the
//     "Knowledge sections" list;
//   - the GLOSSARY browse view, rendered once any browse parameter is in the
//     URL (`KnowledgeIndex.tsx` BROWSE_PARAMS): "Search the glossary", the
//     Display tabs, the kind filter and the letter rail.
// Clearing every parameter returns to the hub, which is why the reset test
// below expects the hub and not an empty glossary.
test.use({ ...REDUCED_MOTION, locale: 'en-US', storageState: { cookies: [], origins: [] } });
test.setTimeout(120_000);

const hubSearch = (page: Page) =>
  page.getByRole('searchbox', { name: 'Search Knowledge', exact: true });
const glossarySearch = (page: Page) =>
  page.getByRole('searchbox', { name: 'Search the glossary', exact: true });

async function dismissConsent(page: Page) {
  const necessary = page.getByRole('button', { name: 'Necessary Only', exact: true });
  if (await necessary.isVisible()) await necessary.click();
}

async function openHub(page: Page) {
  await gotoReady(page, '/tags');
  await expect(hubSearch(page)).toBeVisible({ timeout: 45_000 });
  await dismissConsent(page);
}

async function openGlossary(page: Page, path: string) {
  await gotoReady(page, path);
  await expect(glossarySearch(page)).toBeVisible({ timeout: 45_000 });
  await dismissConsent(page);
}

test('hub search opens a definition and Back restores the search', async ({ page }) => {
  await openHub(page);
  await hubSearch(page).fill('bisexual');
  await hubSearch(page).press('Enter');
  await expect(page).toHaveURL(/\/tags\?q=bisexual$/);
  await expect(glossarySearch(page)).toHaveValue('bisexual', { timeout: 45_000 });
  await page.locator('main a[href="/tags/bisexual"]').first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Bisexual', exact: true })).toBeVisible({
    timeout: 30_000,
  });
  await page.goBack();
  await expect(glossarySearch(page)).toHaveValue('bisexual', { timeout: 45_000 });
  await expect(page).toHaveURL(/\/tags\?q=bisexual$/);
});

test('every hub section link resolves to a page', async ({ page }) => {
  await openHub(page);
  const links = page
    .getByRole('navigation', { name: 'Knowledge sections', exact: true })
    .locator('a[href^="/"]');
  const hrefs = await links.evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''));
  expect(hrefs.length, 'the hub lists its sections').toBeGreaterThanOrEqual(9);
  for (const href of hrefs) {
    await page.goto(href);
    await expect(page.getByRole('heading', { level: 1 }).first(), href).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByTestId('tag-not-found'), href).toHaveCount(0);
  }
});

test('the kind filter separates terms from labels and survives reload', async ({ page }) => {
  // The default kind is now All (DEFAULT_TAGS_STATE). The claim kept from the
  // old test is the DISCRIMINATION: a label-kind term is withheld from Terms
  // and included in All and Labels.
  //
  // Fixture is `size-queen`, not `size-m`: the index lists only Knowledge
  // articles (`isKnowledgeArticle`, #6738), and `size-m` is an unverified
  // utility label, so it is withheld from every kind. `size-queen` is a
  // reviewed, published label.
  const label = 'main a[href="/tags/size-queen"]';
  await openGlossary(page, '/tags?q=size+queen');
  const kinds = page.getByRole('group', { name: 'Filters', exact: true });
  await expect(page.locator(label).first()).toBeVisible({ timeout: 30_000 });
  await kinds.getByRole('button', { name: 'Terms', exact: true }).click();
  await expect(page).toHaveURL(/kind=/);
  await expect(page.locator(label)).toHaveCount(0);
  await kinds.getByRole('button', { name: 'Labels', exact: true }).click();
  await expect(page.locator(label).first()).toBeVisible();
  await page.reload();
  await expect(kinds.getByRole('button', { name: 'Labels', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
    { timeout: 45_000 },
  );
});

test('the display tabs switch views and arrow keys move focus', async ({ page }) => {
  // Grid is the default and is omitted from the URL, and a bare /tags is the
  // hub — so selecting Grid with no other parameter leaves the glossary. The
  // views are exercised under a search so the browse view stays mounted.
  await openGlossary(page, '/tags?q=gay');
  for (const mode of ['List', 'Chips', 'Graph', 'Grid']) {
    const tab = page.getByRole('tab', { name: mode, exact: true });
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    if (mode === 'Graph') await expect(page.getByTestId('tag-graph-error')).toHaveCount(0);
  }
  await expect(page).toHaveURL(/\/tags\?q=gay$/);

  await page.getByRole('tab', { name: 'Grid', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  const list = page.getByRole('tab', { name: 'List', exact: true });
  await expect(list).toBeFocused();
  await expect(list).toHaveAttribute('aria-selected', 'true');
  await expect(page).toHaveURL(/view=list/);
});

test('letter selection survives reload', async ({ page }) => {
  await openGlossary(page, '/tags?letter=B');
  const letter = page.getByRole('button', { name: 'Terms starting with B', exact: true });
  await expect(letter).toHaveAttribute('aria-pressed', 'true', { timeout: 45_000 });
  await page.reload();
  await expect(letter).toHaveAttribute('aria-pressed', 'true', { timeout: 45_000 });
  const titles = page.locator('main a.card-lift .text-title');
  await expect(titles.first()).toBeVisible();
  for (const title of await titles.allTextContents()) expect(title.trim()).toMatch(/^B/i);
});

test('empty results offer a reset back to the hub', async ({ page }) => {
  await openGlossary(page, '/tags?q=qg-e2e-no-such-term-876532109');
  await expect(page.getByRole('heading', { name: /No terms match/ })).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole('button', { name: 'Reset filters', exact: true }).first().click();
  await expect(page).toHaveURL(/\/tags$/);
  await expect(hubSearch(page)).toBeVisible({ timeout: 15_000 });
});

for (const width of [320, 390, 1280]) {
  test(`hub reflows at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await openHub(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(
      page
        .getByRole('navigation', { name: 'Knowledge sections', exact: true })
        .locator('a')
        .first(),
    ).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, 'the document must not scroll sideways').toBeLessThanOrEqual(0);
    const path = testInfo.outputPath(`knowledge-hub-${width}.png`);
    await page.screenshot({ path });
    await testInfo.attach(`knowledge-hub-${width}`, { path, contentType: 'image/png' });
  });
}

for (const width of [320, 1280]) {
  test(`hub has no serious or critical accessibility violations at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await openHub(page);
    const results = await new AxeBuilder({ page })
      .include('main')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    const blocking = results.violations.filter(
      (v) => v.impact === 'serious' || v.impact === 'critical',
    );
    expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([]);
  });
}
