import { test, expect } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });

for (const width of [390, 1440]) {
  test(`calendar and guide work at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/days', { waitUntil: 'domcontentloaded' });
    await expect(
      page.getByRole('heading', { level: 1, name: 'Awareness days and observances' }),
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Awareness days', exact: true }).first(),
    ).toHaveAttribute('aria-current', 'page');
    const cookieChoice = page.getByRole('button', { name: 'Necessary Only', exact: true });
    if (await cookieChoice.isVisible()) await cookieChoice.click();
    await page.evaluate(() => document.fonts.ready);
    const monthNav = page.getByRole('navigation', { name: 'Jump to a month' });
    await expect(monthNav.getByRole('link', { name: 'Oct', exact: true })).toHaveAttribute(
      'href',
      '#days-month-10',
    );
    await monthNav.getByRole('link', { name: 'Oct', exact: true }).click();
    await expect(page.locator('#days-month-10')).toBeInViewport();
    await expect(page.locator('#days-month-2')).toContainText('United Kingdom: February');
    await expect(page.locator('#days-month-5')).toContainText('Germany: May');
    await expect(page.locator('#days-month-10')).toContainText('United States: October');
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page
      .locator('#days-month-10')
      .getByRole('link', { name: 'Coming Out Day', exact: true })
      .click();
    await expect(page.getByRole('heading', { level: 1, name: 'Coming Out Day' })).toBeVisible();
    await expect(
      page.getByText('There is no deadline and no duty to disclose.', { exact: false }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Sources and further reading', exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Coming Out', exact: true })).toHaveAttribute(
      'href',
      /\/tags\/coming-out$/,
    );
    await expect(page.getByRole('link', { name: 'Browse linked events' })).toHaveAttribute(
      'href',
      /observance=coming-out-day/,
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    const cards = page
      .locator('main .grid > div')
      .filter({ has: page.locator('a[href*="/events/"]') });
    for (const card of await cards.all()) {
      const bounds = await card.boundingBox();
      if (bounds) expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    }
    await page.getByRole('link', { name: 'All awareness days' }).click();
    await expect(
      page.getByRole('heading', { name: 'Through the year', exact: true }),
    ).toBeVisible();
  });
}

test('memorial guide keeps support and shows sources before event listings', async ({ page }) => {
  await page.goto('/days/world-aids-day', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { level: 1, name: 'World AIDS Day' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Need support/ })).toHaveAttribute('href', /\/help$/);
  await expect(page.getByText(/^in \d+ days$/)).toHaveCount(0);
  await expect(page.getByRole('link', { name: /WHO: World AIDS Day/ })).toHaveAttribute(
    'href',
    'https://www.who.int/campaigns/world-aids-day',
  );
  await expect(
    page.getByRole('heading', { name: 'Meaning and history', exact: true }),
  ).toBeVisible();
  expect(
    await page
      .locator('#obs-about')
      .evaluate((about) =>
        Boolean(
          about.compareDocumentPosition(document.querySelector('#obs-events')!) &
          Node.DOCUMENT_POSITION_FOLLOWING,
        ),
      ),
  ).toBe(true);
});
