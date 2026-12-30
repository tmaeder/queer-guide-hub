import { expect, test } from '@playwright/test';

test.describe('Countries quality remediation — production', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('published editorial renders with canonical metadata', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/country/albania', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: /Albania/ }).first()).toBeVisible();
    await expect(page.getByText('Tirana Pride since 2011', { exact: true })).toBeVisible();
    const about = page.locator('#about');
    await about.getByRole('button', { name: 'Show more' }).click();
    await expect(about.getByText(/Albania is notable for its high equality score/)).toBeVisible();
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://queer.guide/country/albania',
    );
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('review editorial is not exposed', async ({ page }) => {
    await page.goto('/country/afghanistan', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: /Afghanistan/ }).first()).toBeVisible();
    await expect(page.getByText('Same-sex activity is criminalized', { exact: true })).toHaveCount(0);
  });

  test('territory remains accessible and is noindex', async ({ page }) => {
    await page.goto('/country/antarctica', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: /Antarctica/ }).first()).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex,nofollow');
  });

  test('country sitemap uses the database publishability predicate', async ({ request }) => {
    const response = await request.get('/sitemap-places.xml');
    expect(response.ok()).toBeTruthy();
    const xml = await response.text();
    expect(xml).toContain('/country/albania');
    expect(xml).not.toContain('/country/antarctica');
  });

  test('country health RPC is not public', async ({ request }) => {
    const response = await request.post(
      'https://xqeacpakadqfxjxjcewc.supabase.co/rest/v1/rpc/country_quality_health',
      { headers: { apikey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '' }, data: {} },
    );
    expect([401, 403]).toContain(response.status());
  });
});
