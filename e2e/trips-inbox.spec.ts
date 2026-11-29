import { test, expect } from '@playwright/test';

/**
 * Smoke tests for /trips/inbox and the /bookings → /hub/plans redirect.
 *
 * The /bookings route was consolidated into /trips, which the 2026-07 hub
 * declutter folded into /hub/plans (routes.tsx LocalizedRedirect map); the
 * tests assert the consolidation, which is what users actually experience.
 *
 * Signed-out only — same rationale as trips.spec.ts. Authenticated flows
 * (orphans rendering, attach-to-trip, suggestion → create trip) need
 * test fixtures we don't keep in CI yet; those are covered by manual UAT
 * in the Wave 1 verification plan.
 *
 * Run against a deploy preview or queer.guide:
 *   E2E_BASE_URL=https://queer.guide npx playwright test e2e/trips-inbox.spec.ts
 */

test.describe('/bookings → /hub/plans redirect', () => {
  test('redirects to the plans module', async ({ page }) => {
    await page.goto('/bookings');
    await page.waitForLoadState('domcontentloaded');
    await expect(page).toHaveURL(/\/hub\/plans(\/|$|\?)/);
  });

  test('preserves the redirect for locale-prefixed URLs', async ({ page }) => {
    await page.goto('/de/bookings');
    await page.waitForLoadState('domcontentloaded');
    await expect(page).toHaveURL(/\/de\/hub\/plans(\/|$|\?)/);
  });
});

test.describe('/trips/inbox (signed out)', () => {
  // The chromium project applies the admin storageState whenever E2E_ADMIN_*
  // resolves, so "signed out" has to be ASKED for — a spec that merely never
  // signs in is signed IN. Those secrets began resolving between the 08-18 and
  // 08-19 nightlies, which is when these cases started failing there while
  // passing locally, where no credentials exist.
  test.use({ storageState: { cookies: [], origins: [] } });

  test('renders the trips signed-out hero, not a crash', async ({ page }) => {
    await page.goto('/trips/inbox');
    await page.waitForLoadState('domcontentloaded');

    // Signed-out users get the same hub auth gate as /trips: a "Sign In" LINK
    // to /auth (the header's "Sign in" is a separate button, so a link match
    // can only be the gate's CTA). Not a blank or error screen.
    await expect(
      page.getByRole('link', { name: /^(sign in|anmelden|connexion|iniciar)/i }).first(),
    ).toBeVisible({ timeout: 15000 });
  });

  test('does not console.error on first paint', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('/trips/inbox');
    await page.waitForLoadState('networkidle');

    const ours = errors.filter(
      (e) =>
        !/sentry|posthog|google|umami|cloudflare/i.test(e) &&
        !/failed to fetch dynamically imported module/i.test(e) &&
        !/manifest\.webmanifest/i.test(e) &&
        // Network/cert errors are infrastructure, not application code.
        // Sandboxed CI runners may not trust the public CA chain.
        !/net::ERR_(CERT|DNS|NAME|CONNECTION|NETWORK|INTERNET)_/i.test(e),
    );
    expect(ours, `Unexpected console errors:\n${ours.join('\n')}`).toHaveLength(0);
  });
});

test.describe('header user menu', () => {
  test('no longer exposes a standalone /bookings link', async ({ browser }) => {
    // Even when not authenticated, the menu items array is bundled into
    // the JS. We can't open the user menu without an account, so instead
    // we assert no anchor in the entire page points at /bookings — that
    // would only happen if we forgot to remove the nav entry.
    //
    // This assertion is SIGNED-OUT by construction: it waits for the /hub/plans
    // auth gate's "Sign in" link as the app-mounted signal. The default
    // `chromium` project carries the admin storageState from auth.setup.ts, so
    // running it on the shared `page` signs the visitor in, the gate renders the
    // planner instead of a sign-in link, and the wait times out — which is what
    // it did on every nightly from 2026-08-19, the run in which E2E_ADMIN_EMAIL /
    // _PASSWORD first resolved. Mint an explicit anonymous context (same pattern
    // as kink-checklist.spec.ts) rather than depending on the project's state.
    const anonContext = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const anonPage = await anonContext.newPage();
    try {
      await anonPage.goto('/trips', { waitUntil: 'domcontentloaded' });
      // /trips redirects anon to the /hub/plans auth gate; its Sign In link is
      // the app-mounted signal (networkidle never settles on prod).
      await expect(anonPage).toHaveURL(/\/hub\/plans/, { timeout: 15_000 });
      await anonPage
        .getByRole('link', { name: /sign in/i })
        .first()
        .waitFor({ timeout: 15_000 });
      const directLinks = anonPage.locator('a[href$="/bookings"], a[href*="/bookings?"]');
      expect(await directLinks.count()).toBe(0);
    } finally {
      await anonContext.close();
    }
  });
});
