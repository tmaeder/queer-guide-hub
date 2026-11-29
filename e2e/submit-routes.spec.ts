import { test, expect } from '@playwright/test';

// Regression: the per-type submit/<slug> routes (#1444) fixed the /:locale? collision
// so /submit/news no longer 404s — but those static routes carry no :contentType param,
// so SubmitForm must derive the type from the path or it shows "Unknown submission type".
// This asserts every hub-linked type renders its actual form heading.
const TYPES: Array<{ id: string; heading: RegExp }> = [
  { id: 'event', heading: /Submit Event/i },
  { id: 'venue', heading: /Submit Venue/i },
  { id: 'product', heading: /Submit Product/i },
  { id: 'personality', heading: /Submit Personality/i },
  { id: 'tag', heading: /Submit Tag/i },
  { id: 'news', heading: /Submit News/i },
];

test.describe('submission type routes render their form', () => {
  for (const { id, heading } of TYPES) {
    test(`/submit/${id} renders its form (not 404 / Unknown type)`, async ({ page }) => {
      await page.goto(`/submit/${id}`);
      await page.waitForLoadState('domcontentloaded');
      await expect(page.getByRole('heading', { name: heading })).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole('heading', { name: 'Page not found' })).toHaveCount(0);
      await expect(page.getByText('Unknown submission type')).toHaveCount(0);

      // The heading alone is NOT enough, and that gap shipped a real defect:
      // `/submit/place` declared a content type that did not exist, so
      // `resolveFields` returned [] and the page rendered its heading over a
      // form with ZERO inputs, submitting `data: {}`. This spec passed
      // throughout. A submission form with no fields is never correct.
      const fields = page.locator(
        'form input:not([type=hidden]):not([name=website]), form textarea, form select, form [role=combobox]',
      );
      await expect(fields.first()).toBeVisible({ timeout: 15_000 });
    });
  }

  // `place` was removed from the registry rather than repaired: it named a
  // `places` content type and a `public.places` table, and neither exists.
  // It must degrade to the honest "unknown type" screen, not to a form.
  test('/submit/place is an honest unknown type, not a fieldless form', async ({ page }) => {
    await page.goto('/submit/place');
    await page.waitForLoadState('domcontentloaded');
    await expect(page.getByText('Unknown submission type')).toBeVisible({ timeout: 15_000 });
  });

  test('locale-prefixed /de/submit/news renders the form', async ({ page }) => {
    await page.goto('/de/submit/news');
    await page.waitForLoadState('domcontentloaded');
    await expect(page.getByRole('heading', { name: /Submit News/i })).toBeVisible({ timeout: 15_000 });
  });
});
