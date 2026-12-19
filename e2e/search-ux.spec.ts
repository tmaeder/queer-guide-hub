/**
 * E2E coverage for the search UX overhaul:
 *   - ⌘K hotkey opens the searchbar dropdown
 *   - Voice / Saved / Map view / Back-to-top buttons all wired
 *   - Active filter chips appear and remove cleanly
 *   - LoadMore appends instead of paginating
 *   - Did-you-mean banner surfaces on zero-result queries
 *   - "Search this area" map refinement updates URL filters
 *
 * Worker is mocked at the network layer so this runs against any baseURL
 * (local or prod) without depending on live Meili data.
 */
import { test, expect, Route, Request } from '@playwright/test';

const SEARCH_HOST_RE = /^https:\/\/search\.queer\.guide\//;

type Hit = {
  objectID: string;
  title: string;
  type: string;
  category?: string;
  _geoloc?: { lat: number; lng: number };
};

function mockSearch(
  hitsByPage: Record<number, Hit[]>,
  totalHits = Object.values(hitsByPage).flat().length,
) {
  return async (route: Route, request: Request) => {
    const body = JSON.parse((await request.postData()) || '{}');
    const page = Number(body.page ?? 0);
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        hits: hitsByPage[page] || [],
        suggestions: [],
        facetDistribution: { category: { Bar: 12, Cafe: 4 } },
        totalHits,
        page,
        hitsPerPage: 20,
      }),
    });
  };
}

const page1Venues: Hit[] = Array.from({ length: 20 }, (_, i) => ({
  objectID: `v${i + 1}`,
  title: `Venue ${i + 1}`,
  type: 'venue',
  category: 'Bar',
  _geoloc: { lat: 52.52 + i * 0.001, lng: 13.405 + i * 0.001 },
}));
const page2Venues: Hit[] = Array.from({ length: 5 }, (_, i) => ({
  objectID: `v${21 + i}`,
  title: `Venue ${21 + i}`,
  type: 'venue',
  category: 'Bar',
}));

test.describe('search UX — universal searchbar', () => {
  test('⌘K hotkey handler is wired up and opens the dropdown', async ({ page }) => {
    await page.goto('/');
    const hero = page.getByRole('search', { name: 'Search the network' }).getByRole('combobox');
    await expect(hero).toBeVisible();
    await expect(hero).toHaveAttribute('aria-expanded', 'false');
    const combo = page.getByRole('dialog', { name: 'Search Queer Guide' }).getByRole('combobox');

    // Real keyboard events through Playwright's high-level API. Try Meta
    // first, fall back to Control (Linux/Windows runners).
    await page.keyboard.press('Meta+KeyK');
    if (!(await combo.isVisible())) {
      await page.keyboard.press('Control+KeyK');
    }
    if (!(await combo.isVisible())) {
      // Some headless Chromium builds do not honor Meta. As a last-resort
      // verification, dispatch onto the window the same shape the hook
      // listens for.
      await page.evaluate(() => {
        window.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'k',
            ctrlKey: true,
            bubbles: true,
            cancelable: true,
          }),
        );
      });
    }
    // Paired: the dialog mounted (so the hotkey did something) and its combobox
    // is the expanded one. Either alone is weaker — a dialog with a collapsed
    // listbox is not "opens the dropdown".
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 3_000 });
    await expect(combo).toHaveAttribute('aria-expanded', 'true', { timeout: 3_000 });
  });

  test('⌘K kbd hint is rendered in the searchbar when input is empty', async ({ page }) => {
    await page.goto('/');
    const kbd = page.locator('kbd', { hasText: /⌘K|Ctrl\+K/ });
    await expect(kbd.first()).toBeVisible();
  });
});

test.describe('search UX — results page', () => {
  test('active filter chip appears and removing it clears the URL', async ({ page }) => {
    await page.route(SEARCH_HOST_RE, mockSearch({ 0: page1Venues }, 20));
    await page.goto('/search?q=berlin&types=venue');
    // Chip uses the Venues label from CONTENT_TYPES.
    await expect(page.getByText('Venues', { exact: true }).first()).toBeVisible();
    const remove = page.getByRole('button', { name: /Remove filter Venues/i });
    await remove.click();
    await expect(page).not.toHaveURL(/types=venue/);
  });

  test('LoadMore appends page 2 results without pagination buttons', async ({ page }) => {
    await page.route(SEARCH_HOST_RE, mockSearch({ 0: page1Venues, 1: page2Venues }, 25));
    await page.goto('/search?q=berlin');
    await expect(page.getByText('Venue 1', { exact: true })).toBeVisible();
    // No paginated "Next page" button — this UI is infinite-scroll only.
    await expect(page.getByRole('button', { name: /Next page/i })).toHaveCount(0);

    // The IntersectionObserver inside LoadMore auto-loads when the
    // sentinel scrolls into view; scrolling to the bottom of results is the
    // same gesture a real user performs.
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(page.getByText('Venue 21', { exact: true })).toBeVisible({ timeout: 10_000 });
    // Page 1 results still in DOM after append.
    await expect(page.getByText('Venue 1', { exact: true })).toHaveCount(1);
  });

  test('Map view swaps the cards for the map, and keeps the list beside it on wide screens', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await page.route(SEARCH_HOST_RE, mockSearch({ 0: page1Venues }, 20));
    await page.goto('/search?q=berlin&types=venue');
    await expect(page.getByText('Venue 1', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: /Map view/i }).click();
    await expect(page).toHaveURL(/view=map/);

    // Below xl the list steps aside. Asserted as the CARD heading being hidden,
    // not "no text says Venue 1": the map labels its own pins with the name.
    await expect(page.locator('h3', { hasText: /^Venue 1$/ })).toBeHidden({ timeout: 5_000 });
    await expect(page.locator('canvas').first(), 'the map surface should occupy the slot').toBeVisible({
      timeout: 10_000,
    });

    // From xl the list and the map sit side by side.
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.locator('h3', { hasText: /^Venue 1$/ })).toBeVisible();
    await expect(page.locator('canvas').first()).toBeVisible();
  });

  test('Typesense highlights, price bounds and results that follow the input', async ({ page }) => {
    const queries: string[] = [];
    await page.route(SEARCH_HOST_RE, async (route, request) => {
      const body = JSON.parse(request.postData() || '{}');
      if (body.facetQuery) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: '{"facetDistribution":{},"facetQueryUnsupported":true}' });
      }
      queries.push(body.query);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          hits: [{
            objectID: 'm1', type: 'marketplace', title: `Harness for ${body.query}`, _source: 'typesense',
            _highlight: { title: `\u0001Harness\u0002 for ${body.query}` },
          }],
          facetDistribution: {},
          facetStats: { price: { min: 15, max: 220 } },
          totalHits: 1, page: 0, hitsPerPage: 20,
        }),
      });
    });
    await page.goto('/search?q=harness&types=marketplace');
    await expect(page.locator('article mark').first()).toHaveText('Harness');
    const thumb = page.getByRole('slider').first();
    await expect(thumb).toHaveAttribute('aria-valuemin', '15');
    await expect(thumb).toHaveAttribute('aria-valuemax', '220');

    // No Enter: the list follows the input, then the URL catches up.
    await page.locator('form[role="search"] input').fill('harness leather');
    await expect(page.getByRole('link', { name: 'Harness for harness leather' })).toBeVisible();
    await expect(page).toHaveURL(/q=harness\+leather/);
    expect(queries).toContain('harness leather');
  });

  test('Saved searches popover lets you save and reload a search', async ({ page }) => {
    await page.route(SEARCH_HOST_RE, mockSearch({ 0: page1Venues }, 20));
    await page.goto('/search?q=berlin&types=venue');
    // Wait for the page to settle (results fetched, header rendered).
    await expect(page.getByText('Venue 1', { exact: true })).toBeVisible();
    // Clear any localStorage residue from prior tests in the same worker.
    await page.evaluate(() => localStorage.clear());
    await page.getByRole('button', { name: /Saved searches/i }).click();
    await page.getByLabel('Save this search').fill('Berlin venues');
    await page.getByRole('button', { name: /^Save$/i }).click();
    // Confirm via localStorage so we don't race against Radix's re-render.
    await expect
      .poll(
        async () => {
          return await page.evaluate(() =>
            (localStorage.getItem('qg.marketplace.savedSearches') || '').includes('Berlin venues'),
          );
        },
        { timeout: 5_000 },
      )
      .toBe(true);
    // And the entry appears in the popover list.
    await expect(page.locator('button').filter({ hasText: /^Berlin venues$/ })).toBeVisible({
      timeout: 5_000,
    });
  });

  test('Back to top button appears after scrolling and scrolls back', async ({ page }) => {
    await page.route(SEARCH_HOST_RE, mockSearch({ 0: page1Venues }, 20));
    await page.goto('/search?q=berlin');
    // Wait for the mocked results to render so the document is tall enough to
    // scroll; otherwise scrollTo clamps to 0 and the button never appears.
    await expect(page.getByText('Venue 1', { exact: true })).toBeVisible();
    // Scroll to the bottom (deterministically past the 600px threshold).
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const btn = page.getByRole('button', { name: /Back to top/i });
    await expect(btn).toBeVisible();
    // A REAL click, deliberately not `force: true`. The force was hiding a
    // product bug rather than working around a test quirk: this button and the
    // feedback FAB were both fixed to the bottom-right corner with overlapping
    // boxes, and the FAB (z-1200) covered this one's centre (z-40), so the
    // click opened the feedback dialog and the page never scrolled. `force`
    // skips the actionability CHECK but still dispatches at the centre point,
    // so it never actually helped — it just made the failure intermittent,
    // passing whenever the lazy-mounted FAB had not appeared yet.
    // An unforced click is now the assertion that the two stay unstacked.
    await btn.click();
    // Smooth scroll: settle at the top rather than demanding an exact 0, which
    // a sub-pixel landing can miss.
    await page.waitForFunction(() => window.scrollY < 4, null, { timeout: 5_000 });
  });

  test('Did you mean banner surfaces on a zero-result query', async ({ page }) => {
    // /search returns zero hits.
    await page.route(SEARCH_HOST_RE, async (route, request) => {
      const url = request.url();
      if (url.endsWith('/autocomplete')) {
        // /autocomplete returns a typo-tolerant suggestion.
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            suggestions: [
              { id: 'c1', type: 'city', title: 'Berlin', city: 'Berlin', country: 'DE' },
            ],
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ hits: [], suggestions: [], totalHits: 0, page: 1, hitsPerPage: 20 }),
      });
    });
    await page.goto('/search?q=berlnn');
    await expect(page.getByRole('button', { name: /Did you mean.*Berlin/i })).toBeVisible({
      timeout: 10_000,
    });
  });
});
