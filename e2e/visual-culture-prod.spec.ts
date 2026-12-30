import { test, expect } from '@playwright/test';

// MapLibre startup is resource-heavy; keep this release journey serial so the
// map assertion measures production behavior rather than four local browsers
// competing for the same renderer process.
test.describe.configure({ mode: 'serial' });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('queer-guide-cookie-consent', 'accepted');
    localStorage.setItem('qg_safe_mode', 'on');
  });
});

test('culture index and sourced flag detail render on production', async ({ page }) => {
  await page.goto('/culture/visual');
  await expect(
    page.getByRole('heading', { name: 'Visual culture is a route, not decoration.' }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: /Rainbow Pride Flag/i })).toBeVisible();
  await expect(page.locator('#culture-hanky')).toHaveCount(0);

  await page.goto('/culture/rainbow-pride');
  await expect(page.getByRole('heading', { name: 'Rainbow Pride Flag' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Provenance' })).toBeVisible();
  await expect(page.getByText('Queer Guide curated pride-flag registry')).toBeVisible();
});

test('global search routes a cultural result to its canonical page', async ({ page }) => {
  await page.goto('/search?q=Rainbow%20Pride%20Flag');
  const result = page.locator('a[href$="/culture/rainbow-pride"]').first();
  await expect(result).toBeVisible({ timeout: 20_000 });
  await result.click();
  await expect(page).toHaveURL(/\/culture\/rainbow-pride$/);
});

test('map exposes approved cultural filters and serializes them into the URL', async ({ page }) => {
  await page.goto('/map');
  await page.getByRole('button', { name: /^Filters/ }).click();
  await expect(page.getByText('Visual culture', { exact: true })).toBeVisible();
  await expect(
    page.getByText(/Profiles and live personal locations are never shown/),
  ).toBeVisible();
  await page.getByPlaceholder('Search flags and symbols…').fill('Rainbow Pride');
  await page.getByRole('option', { name: /Rainbow Pride Flag/ }).click();
  await expect(page).toHaveURL(/culture=[0-9a-f-]{36}/);
});

test('adult reference requires Safe Mode off and explicit 18+ affirmation', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('qg_safe_mode', 'off'));
  await page.goto('/culture/visual');
  await page.getByRole('button', { name: 'Show the 18+ reference' }).click();
  await expect(page.getByTestId('age-affirmation-modal')).toBeVisible();
  await page.getByTestId('age-affirmation-confirm').click();
  await expect(page.getByText('Heavy S&M', { exact: true })).toBeVisible();
});

test('age affirmation API is private, signed and non-indexable', async ({ request, baseURL }) => {
  const response = await request.post('/api/adult/affirm', {
    headers: {
      Origin: new URL(baseURL!).origin,
      'x-qg-age-affirmation': 'confirmed',
    },
  });
  expect(response.status()).toBe(200);
  expect(response.headers()['cache-control']).toBe('private, no-store');
  expect(response.headers()['x-robots-tag']).toContain('noindex');
  expect(response.headers()['set-cookie']).toContain('HttpOnly');
  expect(response.headers()['set-cookie']).toContain('Path=/api');
});
