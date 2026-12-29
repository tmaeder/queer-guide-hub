import { test, expect } from '@playwright/test';

// Happy path for /tags.
//
// Rewritten 2026-12-24 for the Knowledge hub (#6147 and later). Bare /tags is
// now the hub: an h1 "Knowledge", a "Search Knowledge" form and an "Explore
// sections" list. The glossary browse view (search box, display tabs, letter
// rail) still exists, but only once a browse parameter is in the URL
// (`KnowledgeIndex.tsx` BROWSE_PARAMS), so the hub's search form hands over to it.
//
// Detail tests live alongside each fix — see:
//   e2e/tags-graph.spec.ts        (P0-1)
//   e2e/tags-age-gate.spec.ts     (P0-3)
//   e2e/tags-not-found.spec.ts    (P1-4)
//   e2e/tags-url-state.spec.ts    (P1-1)

// Directory order across all three groups. A section added or removed is
// a product change this spec should be told about.
const SECTIONS = [
  'Identity',
  'Sex & relationships',
  'Health',
  'Culture & community',
  'Personalities',
  'History',
  'Awareness days',
  'Places',
  'Rights & society',
  'Safety & support',
];

test.use({ storageState: { cookies: [], origins: [] } });

test.describe('@smoke /tags happy path', () => {
  test('the hub renders its sections and search', async ({ page }) => {
    await page.goto('/tags');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Knowledge', exact: true }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(
      page.getByRole('searchbox', { name: 'Search Knowledge', exact: true }),
    ).toBeVisible();
    const nav = page.getByRole('navigation', { name: 'Knowledge sections', exact: true });
    await expect(nav.getByRole('heading', { level: 2, name: 'Explore sections' })).toBeVisible();
    await expect(nav.getByRole('heading', { level: 3 })).toHaveText([
      'Personal life',
      'Culture & history',
      'Places & rights',
    ]);
    await expect(nav.getByRole('heading', { level: 4 })).toHaveText(SECTIONS);
  });

  test('search round-trip lands in the glossary', async ({ page }) => {
    await page.goto('/tags');
    const hubSearch = page.getByRole('searchbox', { name: 'Search Knowledge', exact: true });
    await hubSearch.fill('lesbian');
    await hubSearch.press('Enter');
    await expect(page).toHaveURL(/\/tags\?q=lesbian$/, { timeout: 15_000 });
    // The browse view owns the query from here.
    await expect(page.getByRole('searchbox', { name: /search the glossary/i })).toHaveValue(
      'lesbian',
      { timeout: 45_000 },
    );
    await expect(page.locator('#main-content a[href="/tags/lesbian"]').first()).toBeVisible({
      timeout: 30_000,
    });
  });

  test('every section link resolves to a page', async ({ page }) => {
    await page.goto('/tags');
    const links = page
      .getByRole('navigation', { name: 'Knowledge sections', exact: true })
      .locator('a[href^="/"]');
    await expect(links).toHaveCount(SECTIONS.length, { timeout: 15_000 });
    const hrefs = await links.evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''));
    for (const href of hrefs) {
      const response = await page.goto(href);
      expect(response?.status(), href).toBeLessThan(400);
      await expect(page.getByRole('heading', { level: 1 }).first(), href).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.getByTestId('tag-not-found'), href).toHaveCount(0);
      await expect(
        page.getByRole('heading', { name: /no stop here|no such term/i }),
        href,
      ).toHaveCount(0);
    }
  });

  test('category route renders directly', async ({ page }) => {
    await page.goto('/tags/c/identity');
    await expect(page.getByTestId('tag-not-found')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 15_000 });
  });

  test('unknown slug is a dead end, never the index', async ({ page }) => {
    // Two correct answers depending on where this runs, and the assertion
    // accepts either: against Pages the middleware hard-404s an unknown detail
    // slug at the edge (tags-not-found.spec.ts asserts that status directly);
    // against a dev server there is no edge, so the SPA's own not-found branch
    // renders. What must NEVER happen — and what this actually guards — is
    // silently falling back to the index.
    //   edge  — `functions/_middleware.ts` notFoundHtml → "No stop here."
    //   SPA   — `tags.detail.notFound.title` → "No such term"
    await page.goto('/tags/asdfgibberish-not-real');
    await expect(
      page.getByRole('heading', { name: /no stop here|no such term/i }).first(),
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('searchbox', { name: /search knowledge/i })).toHaveCount(0);
    await expect(page.getByRole('searchbox', { name: /search the glossary/i })).toHaveCount(0);
  });

  test('the deleted topic hubs redirect rather than 404', async ({ page }) => {
    await page.goto('/tags/topic/coming-out');
    await expect(page).toHaveURL(/\/tags\/?(\?.*)?$/, { timeout: 15_000 });
  });
});
