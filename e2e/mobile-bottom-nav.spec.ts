import { test, expect, type Page } from '@playwright/test';
import { REDUCED_MOTION } from './support/reducedMotion';
// Moved to support/ so a11y-mobile-chrome.spec.ts uses the same one — a
// second copy of this workaround would drift from this one.
import { dismissCookieBanner } from './support/consentBanner';

/**
 * Mobile bottom navigation bar (MobileBottomNav + MobileNavSheet).
 *
 * Runs against the configured baseURL — defaults to production
 * (https://queer.guide); localhost is CORS-blocked by Supabase, so prod is the
 * real target (same rationale as visual-mobile.spec.ts). All cases use the
 * anonymous state — no Supabase data or auth fixture required.
 *
 * Reduced motion is forced out of habit from when this bar slid away on
 * scroll-down. It no longer does — the island dock never scrolls away (design
 * panel 12, §10 rule 4) — so nothing here depends on the setting any more.
 */
// The chromium project carries the admin storageState whenever the E2E_ADMIN_*
// secrets resolve, so the "anonymous state" this file documents has to be ASKED
// for — a spec that merely never signs in is signed IN. Those secrets started
// resolving between the 2026-08-18 and 08-19 nightlies, which is when all eight
// cases here began failing: the bar renders different destinations for a signed-
// in user, and the two gating cases assert on a redirect that no longer happens.
test.use({ ...REDUCED_MOTION, storageState: { cookies: [], origins: [] } });

const MOBILE = { width: 390, height: 844 };
// Scoped to the fixed bottom bar — the desktop header renders its own nav
// landmark ("Primary"), and a bare aria-label match would be ambiguous.
const bottomNav = (page: Page) => page.locator('nav.fixed[aria-label="Navigation"]');

/**
 * Destinations are addressed by HREF, never by label.
 *
 * The visible text comes from `t(tab.labelKey, FALLBACK_LABEL[tab.id])`, so the
 * translation wins and the fallback renders only when a key is MISSING. This
 * file asserted the fallbacks — `Explore` — while en.json has said `Browse`
 * for some time, so six cases failed against a perfectly healthy bar. Same
 * shape as the map lens rename: a spec pinned to a label the product no longer
 * shows. The hrefs are a documented stability guarantee (MobileBottomNav:
 * "Its href stays `/search`"), so they are the honest handle.
 */
const TABS = { home: '/', explore: '/search', hub: '/hub', you: '/me' } as const;
const tab = (page: Page, href: string) => bottomNav(page).locator(`a[href="${href}"]`);

/**
 * Wait for the React app to mount. `networkidle` never settles against prod
 * (analytics/realtime connections keep the network busy indefinitely), so we
 * key on the root element getting children instead.
 */
async function waitForAppMount(page: Page) {
  await page.waitForFunction(
    () => (document.getElementById('root')?.children.length ?? 0) > 0,
    undefined,
    { timeout: 30_000 },
  );
}

async function gotoMobile(page: Page, path: string) {
  await page.setViewportSize(MOBILE);
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  await waitForAppMount(page);
  await dismissCookieBanner(page);
  await page.waitForTimeout(300); // hydration / handler binding
}

test.describe('Mobile bottom navigation', () => {
  test.setTimeout(60_000);

  test('renders the four destination tabs at mobile viewport', async ({ page }) => {
    await gotoMobile(page, '/');
    const nav = bottomNav(page);
    await expect(nav).toBeVisible();
    for (const href of Object.values(TABS)) {
      const t = nav.locator(`a[href="${href}"]`);
      await expect(t, `no tab for ${href}`).toBeVisible();
      // Still assert the tab is LABELLED — just not with which word. A blank
      // dock is the regression this case exists to catch; the specific string
      // is the translation team's, not this file's.
      expect((await t.innerText()).trim().length, `${href} tab has no label`).toBeGreaterThan(0);
    }
    // Contributing lives in the Hub menu: the dock has no + button.
    await expect(nav.getByRole('button')).toHaveCount(0);
  });

  test('tabs meet the minimum tap-target size', async ({ page }) => {
    await gotoMobile(page, '/');
    const nav = bottomNav(page);
    for (const href of Object.values(TABS)) {
      const box = await nav.locator(`a[href="${href}"]`).boundingBox();
      expect(box, `${href} tab has a bounding box`).not.toBeNull();
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }
  });

  test('Explore opens the intent chooser on a plain tap', async ({ page }) => {
    // The sheet used to open only on long-press, with a 24px chevron as its
    // sole affordance. An undiscoverable gesture cannot be the entry to
    // primary navigation, so the tab's own tap opens it now.
    await gotoMobile(page, '/');
    const explore = tab(page, TABS.explore);
    // `tab()` already resolves the <a>; the old `ancestor::a` hop existed only
    // because the handle used to be the label text inside it.
    await expect(explore).toHaveAttribute('aria-haspopup', 'dialog');
    await explore.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    // The tap opened the sheet INSTEAD of navigating.
    await expect(page).not.toHaveURL(/\/search\b/);
  });

  test('Explore keeps a real href to the discovery surface', async ({ page }) => {
    // Intercepting the tap must not cost middle-click, "open in new tab" or a
    // no-JS fallback, so the slot stays a genuine link to /search.
    await gotoMobile(page, '/');
    await expect(tab(page, TABS.explore)).toHaveAttribute('href', /\/search$/);
  });

  test('is hidden on desktop viewport', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await waitForAppMount(page);
    await expect(bottomNav(page)).toBeHidden();
  });

  test('the destination hub lists both intents and every browse route', async ({ page }) => {
    await gotoMobile(page, '/');
    await tab(page, TABS.explore).click();

    const sheet = page.getByRole('dialog');
    await expect(sheet).toBeVisible();
    // The sheet's TITLE is translated (`header.mobileNav.menuTitle`, currently
    // "All sections" — this asserted "Explore Queer Guide", a heading the
    // product stopped rendering). What this case is actually named for is the
    // route list below, so assert that and let the copy team own the copy.
    // Each intent is a collapsed line whose sections open beneath it, so the
    // sheet fits one phone screen; a line's sections are one tap away.
    const goingOut = sheet.getByRole('button', { name: /^Going out/ });
    await expect(goingOut).toHaveAttribute('aria-expanded', 'false');
    await goingOut.click();
    await expect(goingOut).toHaveAttribute('aria-expanded', 'true');
    await expect(sheet.locator('a[href$="/going-out"]')).toBeVisible();
    await expect(sheet.locator('a[href$="/venues"]')).toBeVisible();
    await expect(sheet.locator('a[href$="/events"]')).toBeVisible();
    await sheet.getByRole('button', { name: /^Meet/ }).click();
    await expect(sheet.locator('a[href$="/meet"]')).toBeVisible();
    // Support is pinned to the sheet's foot, visible with every line closed.
    await sheet.getByRole('button', { name: /^Meet/ }).click();
    await expect(sheet.locator('a[href$="/help"]')).toBeVisible();
    await expect(sheet.locator('a[href$="/help"]')).toBeInViewport();
  });

  test('tapping a hub destination navigates and closes the sheet', async ({ page }) => {
    await gotoMobile(page, '/');
    await tab(page, TABS.explore).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet).toBeVisible();
    await sheet.getByRole('button', { name: /^Going out/ }).click();
    await sheet.locator('a[href$="/venues"]').click();

    await expect(page).toHaveURL(/\/venues\/?$/);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  // Dating moved to /meet (public Meet, sign-in gated); the Hub sheet is personal only.
  test('Hub opens for anonymous users without Dating, and Dating still requires sign-in', async ({
    page,
  }) => {
    await gotoMobile(page, '/');
    await bottomNav(page).getByText('Hub', { exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Hub' });
    await expect(sheet).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
    await expect(sheet.locator('a[href$="/hub/plans"]')).toHaveCount(1);
    await expect(sheet.getByRole('link', { name: 'Dating', exact: true })).toHaveCount(0);
    await page.goto('/meet/dating');
    // Signed out, /meet/dating shows a sign-in prompt in place (#5826), not a redirect.
    await expect(page).toHaveURL(/\/meet\/dating\/?$/);
    await expect(page.getByRole('main').getByRole('link', { name: /^Sign in$/ })).toBeVisible();
  });

  test('is absent on the full-bleed map route', async ({ page }) => {
    await gotoMobile(page, '/map');
    await expect(bottomNav(page)).toHaveCount(0);
  });
});
