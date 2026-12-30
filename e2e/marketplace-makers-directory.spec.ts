import { test, expect } from '@playwright/test';

/**
 * The makers directory end to end, against the DEPLOYED site.
 *
 * Four separate changes landed on /marketplace/brands in quick succession and
 * each one is only provable in a browser against real data:
 *
 *   1. The four-band rebuild (#3763) — the page was 885 near-empty cards built
 *      around a `story` field that 24 of 885 brands have, while SFW listing
 *      imagery (671 of 885) was never queried at all.
 *   1b. The rotating counter (#3805) RENAMED the first band. "Most listings"
 *      is gone, and deliberately so: the band rotates daily over everyone who
 *      qualifies, so a ranking word would be false and a curation word would
 *      claim an editorial judgement nobody made. The heading lives in
 *      COUNTER_BAND below rather than inline — this spec shipped with the old
 *      string repeated four times and every one of them broke at once.
 *   2. The "#" bucket filing last (#3764) — `localeCompare` sorts digits before
 *      "A", so switching to A–Z opened the index on the junkiest names we hold.
 *   3. The feed-ID retirement (#3776) — a merchant put purchase-order numbers in
 *      Shopify's `vendor` field, and because `brand_key` is GENERATED over it,
 *      each PO number MINTED A MAKER PAGE. 20 of them.
 *
 * **This spec belongs to the NIGHTLY suite, not `e2e-pr.yml`.** Nightly runs the
 * whole directory against `https://queer.guide`, so it is picked up with no
 * registration. The PR job serves a local `vite preview` against the live
 * backend, and three things here would be wrong there: the cover thumbnails are
 * mirrored on `img.queer.guide`, which is Referer-gated and answers `1011` to
 * anything that is not the real origin; the counts below are prod's; and the
 * retired-maker URLs only 404 because prod's data says so.
 *
 * EVERY ABSENCE CHECK CARRIES A PRESENCE CONTROL. "The junk makers are gone"
 * passes just as well when the whole site is down, when the route stopped
 * resolving, or when the brand query silently returns nothing for everyone —
 * so each one is paired with a live maker that must still render. That pairing
 * is the entire reason this file is longer than it looks like it needs to be.
 */

/** Feed-ID artifacts retired by `99100101143000`. Their pages must be gone. */
const RETIRED_MAKERS = ['12807-203758186', '19868-001638740', '9781728209982'];

/** Real makers. Every absence assertion is paired against one of these. */
const LIVE_MAKERS = ['cherrykitten', 'tomboyx'];

/**
 * The counter band's heading. ONE constant, because the four inline copies of
 * its predecessor ("Most listings") all broke together when #3805 renamed it,
 * and this spec runs only in the NIGHTLY suite — so PR CI reported green and
 * the breakage would have surfaced a day later against prod.
 */
const COUNTER_BAND = 'On the counter today';

/**
 * The brand query resolves through an RPC and is measurably slow on a cold
 * edge cache — observed at ~6s on prod. Assertions below wait on the settled
 * state rather than sampling early: a first draft read the DOM at 2.5s, found
 * an empty `<main>` and no robots tag, and would have reported a soft-404
 * regression that does not exist.
 */
const SETTLE = 20_000;

test.describe('makers directory', () => {
  // POSITIVE CONTROL for the two `for...of` blocks below. Emptying either array
  // deletes its generated tests, and the suite then reports green on 7 of 9 —
  // measured, not hypothetical. An absence check whose presence control can be
  // deleted without a failure is the defect this file exists to refuse.
  test('the fixtures are non-empty', () => {
    expect(RETIRED_MAKERS.length).toBeGreaterThan(0);
    expect(LIVE_MAKERS.length).toBeGreaterThan(0);
  });

  test('opens on its bands, with product covers that actually load, and an A–Z view', async ({
    page,
  }) => {
    await page.goto('/marketplace/brands');

    await expect(page.getByRole('heading', { name: COUNTER_BAND })).toBeVisible({
      timeout: SETTLE,
    });
    await expect(page.getByRole('heading', { name: 'Every other maker' })).toBeVisible();

    // Brand logos have a separate monogram fallback. Check the product
    // strips themselves, including lazy images below the fold.
    const covers = page
      .getByRole('heading', { name: COUNTER_BAND })
      .locator('xpath=ancestor::section[1]')
      .locator('li [aria-hidden="true"].grid img');
    expect(await covers.count()).toBeGreaterThan(20);
    await covers.evaluateAll(async (images: HTMLImageElement[]) => {
      await Promise.all(
        images.map((image) => {
          image.loading = 'eager';
          return image.decode();
        }),
      );
    });
    expect(decoded.total).toBeGreaterThan(20);
    expect(decoded.broken).toBe(0);

    // The A–Z index used to be a fourth band ("Everything on the line"). It is
    // now its own view, so assert it is one press away and lists makers.
    await page
      .getByRole('group', { name: 'View makers' })
      .getByRole('button', { name: /A–Z index/ })
      .click();
    await expect(page.getByRole('heading', { level: 3, name: /^[A-Z]$/ }).first()).toBeVisible({
      timeout: SETTLE,
    });
  });

  test('the counter hides while filtering, and its makers rejoin the index', async ({ page }) => {
    // The band is the head of the CATALOGUE, not of the RESULTS. Left up, it
    // puts unrelated makers above a search for something else. But they must
    // not simply vanish either — a maker that is on the counter AND filtered
    // out would be unreachable by the very search meant to find it.
    //
    // No count is asserted here on purpose: #3805 made the band rotate daily,
    // so the size is not a fixed property of the page.
    await page.goto('/marketplace/brands');
    await expect(page.getByRole('heading', { name: COUNTER_BAND })).toBeVisible({
      timeout: SETTLE,
    });

    await page.getByPlaceholder('Search makers').fill('cherrykitten');

    await expect(page.getByRole('heading', { name: COUNTER_BAND })).toBeHidden();
    await expect(page.getByRole('link', { name: 'cherrykitten', exact: true })).toBeVisible();
  });

  test('files "#" at the END of the A–Z index, and publishes no feed-ID artifact', async ({
    page,
  }) => {
    await page.goto('/marketplace/brands');
    await expect(page.getByRole('heading', { name: COUNTER_BAND })).toBeVisible({
      timeout: SETTLE,
    });

    await page.getByRole('button', { name: 'A–Z' }).click();
    await expect(page.getByRole('navigation', { name: /Jump to letter/i })).toBeVisible();

    // THE REGRESSION: localeCompare alone put "#" first, so the index opened on
    // the junkiest names in the catalogue.
    // allTextContents() does not wait; let the A–Z list render first.
    await expect(page.locator('main h3').first()).toBeVisible({ timeout: SETTLE });
    const headings = await page.locator('main h3').allTextContents();
    expect(headings.length).toBeGreaterThan(0);
    expect(headings[0]).toBe('A');
    expect(headings).not.toContain('#');

    // THE RETIREMENT GUARD, asserted over the WHOLE index rather than inside the
    // "#" bucket. Until 2026-09-19 this clicked "Filter by #" and required the
    // one row there — "1979 SAS (Teil der Marc Dorcel Group)" — on the reasoning
    // that an empty bucket would mean the feed-ID retirement had swept a real
    // brand with it. That control is gone, and NOT because anything over-reached:
    // migration 99991789846273 renamed the row to its actual brand, DORCEL,
    // because the vendor field held a legal entity rather than a maker. The row
    // is `status='approved'` with 4 listings and now sorts under D, so "#" is
    // legitimately empty — measured, 0 of 862 live makers sort to it.
    //
    // A control anchored to one row dies the moment that row is correctly
    // edited. The INVARIANT the retirement actually protects survives any
    // rename: no purchase-order number is published as a maker, anywhere. That
    // is asserted here against the full index, which is strictly stronger than
    // the one-row bucket it replaces.
    await expect(page.getByRole('link', { name: /^\d{4,}[- ]\d+/ })).toHaveCount(0);

    // PRESENCE CONTROL for the line above: "no artifacts" passes just as well on
    // an index that renders nothing at all, which is exactly how this spec's
    // sibling assertions have failed before.
    //
    // Counted by HREF, never by link text. A maker row's click target is the
    // absolutely-positioned overlay sibling this repo uses for every card, so it
    // carries an aria-label and NO text content — a `hasText` filter matches
    // zero of the 132 links the page actually renders, which is how the first
    // draft of this control failed against a perfectly healthy index.
    const makerLinks = await page.locator('main a[href^="/marketplace/brands/"]').count();
    expect(makerLinks).toBeGreaterThan(20);
  });

  for (const slug of RETIRED_MAKERS) {
    test(`retired feed-ID maker /${slug} is gone and noindexed`, async ({ page }) => {
      await page.goto(`/marketplace/brands/${slug}`);

      await expect(page.getByRole('heading', { name: 'No maker here.' })).toBeVisible({
        timeout: SETTLE,
      });

      // A dead brand page that 200s without a robots tag is a soft-404 — worse
      // for the index than a real 404, because it looks alive to a crawler.
      const robots = page.locator('meta[name="robots"]');
      await expect(robots).toHaveAttribute('content', 'noindex,nofollow');

      // The escape hatch is the whole reason /marketplace/brands was built.
      await expect(page.getByRole('link', { name: 'All makers' })).toBeVisible();
    });
  }

  for (const slug of LIVE_MAKERS) {
    test(`live maker /${slug} still renders — the control for the retirements`, async ({
      page,
    }) => {
      await page.goto(`/marketplace/brands/${slug}`);

      await expect(page.getByRole('heading', { name: 'No maker here.' })).toBeHidden({
        timeout: SETTLE,
      });
      await expect(page.locator('main h1')).toContainText(/\w/, { timeout: SETTLE });

      // A live maker must NOT be noindexed. Without this the retirement tests
      // above would still pass if someone noindexed the whole route.
      await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
    });
  }

  test('no interactive element is nested inside the row links', async ({ page }) => {
    // Ownership badges sit inside each index row, so the link has to be an
    // absolute overlay sibling. A wrapper is `nested-interactive` — axe
    // serious, WCAG 4.1.2.
    await page.goto('/marketplace/brands');
    await expect(page.getByRole('heading', { name: 'Every other maker' })).toBeVisible({
      timeout: SETTLE,
    });

    const nested = await page.evaluate(() => {
      const sel = 'a,button,input,select,textarea,[role="button"],[role="link"]';
      return [...document.querySelectorAll('main a')].filter((a) => a.querySelector(sel)).length;
    });
    expect(nested).toBe(0);
  });
});
