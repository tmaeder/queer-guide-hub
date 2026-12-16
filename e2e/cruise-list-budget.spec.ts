import { expect, test } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] }, locale: 'en-US', bypassCSP: false });

test('anonymous cruise listing boots and loads grouped departures', async ({ page }) => {
  test.setTimeout(60_000);
  const [response] = await Promise.all([
    page.waitForResponse(
      (result) => result.url().includes('/rest/v1/rpc/list_cruises') && result.ok(),
      { timeout: 45_000 },
    ),
    page.goto('/events/cruises', { waitUntil: 'domcontentloaded' }),
  ]);
  await expect(page.getByRole('heading', { name: 'Queer cruises', exact: true })).toBeVisible();
  const listing = (await response.json()) as {
    total: number;
    items: Array<{ title: string; slug: string; more_dates: Array<{ slug: string }> }>;
  };
  expect(Number.isInteger(listing.total)).toBe(true);
  expect(Array.isArray(listing.items)).toBe(true);
  const slugs: string[] = [];
  for (const item of listing.items) {
    expect(Array.isArray(item.more_dates)).toBe(true);
    slugs.push(item.slug, ...item.more_dates.map((date) => date.slug));
  }
  expect(new Set(slugs).size).toBe(slugs.length);
  if (listing.items.length) {
    await expect(
      page.getByRole('link', { name: listing.items[0].title, exact: true }).first(),
    ).toBeVisible();
  }
});
