import { test, expect } from '@playwright/test';
import { anonHeaders } from './support/anonKey';

/**
 * /spots/:slug (spots P3a) serves the existing venue or organisation page and must declare the
 * old URL canonical until the spots redirect switch; a self-canonical /spots URL would give every
 * venue a duplicate for search engines.
 */
const SUPABASE_URL = process.env.VITE_SUPABASE_URL ?? 'https://xqeacpakadqfxjxjcewc.supabase.co';
const BOT_UA = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';

async function firstSlug(request: import('@playwright/test').APIRequestContext, path: string) {
  const res = await request.get(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: await anonHeaders(request),
  });
  expect(res.ok(), `${path} -> HTTP ${res.status()}`).toBeTruthy();
  const rows = (await res.json()) as Array<{ slug: string }>;
  expect(rows.length, `no fixture row for ${path}`).toBeGreaterThan(0);
  return rows[0].slug;
}

test('a venue under /spots declares /venues canonical to crawlers', async ({ request }) => {
  const slug = await firstSlug(
    request,
    'venues?select=slug&duplicate_of_id=is.null&closed_at=is.null&seo_indexable=eq.true&limit=1',
  );
  const res = await request.get(`/spots/${slug}`, { headers: { 'User-Agent': BOT_UA } });
  expect(res.status()).toBe(200);
  const html = await res.text();
  expect(html).toContain(`<link rel="canonical" href="https://queer.guide/venues/${slug}"`);
  expect(html).not.toContain(`href="https://queer.guide/spots/${slug}"`);
});

test('an organisation slug under /spots renders the organisation page', async ({
  page,
  request,
}) => {
  const slug = await firstSlug(
    request,
    'organizations?select=slug&status=eq.active&duplicate_of_id=is.null&roles=cs.%7Bsupport%7D&roles=not.cs.%7Bvenue%7D&limit=1',
  );
  await page.goto(`/spots/${slug}`);
  await expect(page.locator('h1').first()).toBeVisible({ timeout: 20_000 });
  expect(new URL(page.url()).pathname).toBe(`/spots/${slug}`);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    `https://queer.guide/organizations/${slug}`,
  );
});

test('a folded shadow organisation 301s to its venue at the edge', async ({ request }) => {
  // spot_fold_audit wrote each folded org slug into venue_slug_redirects ("…-location-<uuid>").
  const res = await request.get(
    `${SUPABASE_URL}/rest/v1/venue_slug_redirects?select=old_slug,venues!inner(slug,safety_gated,duplicate_of_id,review_status,gated_location_private,closed_at,closure_status)&old_slug=like.*-location-*&venues.safety_gated=eq.false&venues.gated_location_private=eq.false&venues.duplicate_of_id=is.null&venues.review_status=eq.approved&venues.closed_at=is.null&venues.closure_status=in.(open,unknown)&venues.category=neq.cruising&limit=1`,
    { headers: await anonHeaders(request) },
  );
  expect(res.ok(), `venue_slug_redirects -> HTTP ${res.status()}`).toBeTruthy();
  const [row] = (await res.json()) as Array<{ old_slug: string; venues: { slug: string } }>;
  expect(row, 'no folded org redirect on prod').toBeTruthy();
  const hop = await request.get(`/organizations/${row.old_slug}`, { maxRedirects: 0 });
  expect(hop.status()).toBe(301);
  expect(new URL(hop.headers().location, 'https://queer.guide').pathname).toBe(
    `/venues/${row.venues.slug}`,
  );
});

test('/spots lists places and organisations with kind chips', async ({ page }) => {
  await page.goto('/spots');
  await expect(page.getByRole('heading', { level: 1, name: 'Spots' })).toBeVisible({
    timeout: 20_000,
  });
  for (const name of ['All', 'Places', 'Organizations']) {
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
  }
  await page.getByRole('button', { name: 'Organizations', exact: true }).click();
  await expect(page).toHaveURL(/kind=organization/);
  await expect(page.locator('a[href^="/organizations/"]').first()).toBeVisible({ timeout: 20_000 });
  // Switch off: no card links into /spots yet.
  await expect(page.locator('main a[href^="/spots/"]')).toHaveCount(0);
});
