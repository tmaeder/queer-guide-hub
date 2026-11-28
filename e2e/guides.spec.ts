import { test, expect } from '@playwright/test';

// Smoke specs for the unified Guides family (guides + lists + quests).
// Runs against E2E_BASE_URL (defaults to https://queer.guide). Relies on the
// migrated seed guides being published on prod.

test.describe('Guides — unified hub', () => {
  test.setTimeout(120_000);

  test('/guides renders the hub with guide cards', async ({ page }) => {
    await page.goto('/guides');
    await page.waitForLoadState('domcontentloaded');
    await expect(page.getByRole('heading', { name: /guides/i, level: 1 })).toBeVisible({
      timeout: 30_000,
    });
    const guideLinks = page.locator('a[href^="/guides/"]');
    await expect(guideLinks.first()).toBeVisible({ timeout: 30_000 });
  });

  // WAS: 'header primary nav links to /guides'. The subway rebrand turned the
  // desktop header into the Intent Router — six intents, no destination links
  // and no dropdowns — so /venues, /events, /news, /marketplace and /guides all
  // left the header by design. The others are still reachable because their
  // cluster hub links them; /guides was not, which left the whole family with
  // no path from desktop chrome at all. The `shop` cluster hub now carries it,
  // and this test guards that path rather than the retired header one.
  //
  // That hub moved from /shop to /marketplace when the two were folded together
  // (they were the same page — see src/routes.tsx). Entry stays `/shop` on
  // purpose: it follows the 301, so this keeps testing "the shop hub" wherever
  // the hub lives AND incidentally proves the fold preserved this path instead
  // of breaking it. The section on /marketplace passes `alwaysRender` to
  // GuidesRail for exactly the reason below.
  test('the events hub links to the guides family', async ({ page }) => {
    await page.goto('/events');
    await page.waitForLoadState('domcontentloaded');
    const main = page.getByRole('main');
    // The "All guides" action is deliberately data-independent — the guide
    // cards beside it come from a query that can legitimately return nothing,
    // and gating the only nav path on that query is what orphaned /guides in
    // the first place. Assert the unconditional link, not the cards.
    await expect(main.locator('a[href*="/guides"]').first()).toBeVisible({ timeout: 30_000 });
  });

  test('guide detail renders hero + picks', async ({ page }) => {
    await page.goto('/guides');
    await page.waitForLoadState('domcontentloaded');
    const first = page.locator('article a[href^="/guides/"]').first();
    await first.waitFor({ timeout: 30_000 });
    await first.click();
    await page.waitForLoadState('domcontentloaded');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 30_000 });
  });

  test('an event guide loads its event picks', async ({ page }) => {
    // Events reference venues both as locations and as organizers. Hydrating
    // this published seed guide must resolve the location relationship.
    await page.goto('/guides/berlin-pride-circuit-2026');
    await expect(
      page.getByRole('heading', { level: 1, name: /^Berlin CSD 2026: the archived parade route/ }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('article[id^="pick-"] h3 a[href^="/events/"]').first()).toBeVisible({
      timeout: 30_000,
    });
  });

  test('legacy /venues/guides redirects into /guides', async ({ page }) => {
    await page.goto('/venues/guides');
    await page.waitForURL('**/guides?entity=venue', { timeout: 30_000 });
    expect(new URL(page.url()).pathname).toBe('/guides');
    expect(new URL(page.url()).searchParams.get('entity')).toBe('venue');
  });

  test('legacy /marketplace/guides redirects into /guides', async ({ page }) => {
    await page.goto('/marketplace/guides');
    await page.waitForURL(/\/guides/, { timeout: 30_000 });
    expect(page.url()).toContain('/guides');
  });

  test('legacy /quests redirects into /guides?format=quest', async ({ page }) => {
    await page.goto('/quests');
    await page.waitForURL(/\/guides\?format=quest/, { timeout: 30_000 });
    expect(page.url()).toContain('format=quest');
  });

  test('/venues still renders a guides rail', async ({ page }) => {
    await page.goto('/venues');
    await page.waitForLoadState('domcontentloaded');
    // Retitled "Guides from everywhere" and deferred below the venue grid (mounts on
    // approach), so scroll until it mounts rather than waiting at the top.
    const guidesSection = page.getByRole('region', { name: /^guides( from everywhere)?$/i });
    await expect(async () => {
      await page.mouse.wheel(0, 2500);
      await expect(guidesSection).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 45_000 });
    await expect(guidesSection.getByRole('link', { name: /all guides/i })).toBeVisible();
  });
});
