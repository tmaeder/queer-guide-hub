import { test, expect } from '@playwright/test';

const bot = {
  'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
};
const destinations = [
  ['berlin', 'schoeneberg'],
  ['paris', 'le-marais'],
  ['new-york', 'greenwich-village'],
  ['san-francisco', 'castro-district'],
  ['chicago', 'boystown-northalsted'],
  ['london', 'soho-london'],
  ['barcelona', 'gaixample'],
  ['madrid', 'chueca'],
  ['los-angeles', 'silver-lake-la'],
  ['tokyo', 'shinjuku-ni-chome'],
];

for (const [city, district] of destinations) {
  test(`${city}: city → district → published venue remains crawlable`, async ({ request }) => {
    const response = await request.get(`/city/${city}`, { headers: bot });
    expect(response.status()).toBe(200);
    const html = await response.text();
    expect(html).toContain(`rel="canonical" href="https://queer.guide/city/${city}"`);
    expect(html).toContain('name="description" content="Explore LGBTQ+');
    expect(html).toContain('Introduction sources:');
    expect(html).toContain(`href="/villages/${district}"`);
    expect(html).toContain('href="/country/');
    expect(html).toContain('href="/cities"');
    const cityVenues = new Set([...html.matchAll(/href="(\/venues\/[^"?#]+)"/g)].map((m) => m[1]));
    expect(cityVenues.size).toBeGreaterThan(10);
    expect(html).not.toMatch(/<meta name="robots" content="noindex/);
    const districtResponse = await request.get(`/villages/${district}`, { headers: bot });
    expect(districtResponse.status()).toBe(200);
    const districtHtml = await districtResponse.text();
    expect(districtHtml).toContain(`href="/city/${city}"`);
    expect(districtHtml).not.toMatch(/<meta name="robots" content="noindex/);
    const venue = districtHtml.match(/href="(\/venues\/[^"?#]+)"/);
    expect(venue, 'district exposes its own venues').toBeTruthy();
    const venueResponse = await request.get(venue![1], { headers: bot });
    expect(venueResponse.status()).toBe(200);
    expect(await venueResponse.text()).not.toMatch(/<meta name="robots" content="noindex/);
  });
}

test('Berlin introduction credits are visible and metadata survives hydration', async ({
  page,
}) => {
  await page.goto('/city/berlin');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Berlin', {
    timeout: 20_000,
  });
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    'content',
    /^Explore LGBTQ\+ Berlin/,
  );
  await expect(page.getByText(/^Explore LGBTQ\+ Berlin through/)).toBeVisible();
  await page.getByRole('button', { name: 'Read about Berlin', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Introduction sources', exact: true }),
  ).toBeVisible();
  await expect(
    page.locator('a[href="https://www.visitberlin.de/en/gay-berlin-lgbtq-guide-berlin"]'),
  ).toBeVisible();
});
