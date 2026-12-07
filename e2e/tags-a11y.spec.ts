import { KNOWLEDGE_SECTIONS } from '../src/config/knowledgeSections';
import { KNOWLEDGE_CATEGORY_PHOTOS } from '../src/config/knowledgeCategoryPhotos';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { waitForAppReady } from './support/appReady';
import { REDUCED_MOTION } from './support/reducedMotion';

/**
 * The glossary earns its own a11y spec.
 *
 * It is the densest interactive surface on the public site: a sticky filter
 * spine with a tablist, a 27-button alphabet rail, a taxonomy rail of route
 * links with expanders, and a virtualized result grid — none of which existed
 * before the 2026-08 rebuild, and none of which was covered by
 * `a11y-public-routes.spec.ts`.
 *
 * 320px is the WCAG 1.4.10 reflow width. If anything here overflows, it is the
 * alphabet rail (27 fixed-width buttons) or the horizontal taxonomy rail —
 * both are `overflow-x-auto` on purpose, and the assertion below is that the
 * PAGE does not scroll even though they do.
 */

test.use(REDUCED_MOTION);

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const VIEWPORTS = [
  { name: 'reflow 320', width: 320, height: 800 },
  { name: 'desktop 1280', width: 1280, height: 900 },
];

for (const vp of VIEWPORTS) {
  test(`/tags has no serious/critical axe violations at ${vp.name}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto('/tags');
    await page.waitForLoadState('domcontentloaded');
    await page.waitForSelector('main h1', { timeout: 30_000 });
    await waitForAppReady(page);

    const results = await new AxeBuilder({ page })
      .exclude('footer')
      .disableRules(['link-in-text-block'])
      .withTags(WCAG_TAGS)
      .analyze();

    const blocking = results.violations.filter(
      (v) => v.impact === 'serious' || v.impact === 'critical',
    );
    expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([]);
  });
}

test('a tag page has no serious/critical axe violations', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/tags/lesbian');
  await page.waitForSelector('main h1', { timeout: 30_000 });
  await waitForAppReady(page);

  const results = await new AxeBuilder({ page })
    .exclude('footer')
    .disableRules(['link-in-text-block'])
    .withTags(WCAG_TAGS)
    .analyze();

  const blocking = results.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  );
  expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([]);
});

test('/tags does not scroll horizontally at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/tags');
  await page.waitForSelector('main h1', { timeout: 30_000 });
  await waitForAppReady(page);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, 'horizontal overflow in px').toBeLessThanOrEqual(0);
});

test('exactly one h1', async ({ page }) => {
  await page.goto('/tags');
  await page.waitForSelector('main h1', { timeout: 30_000 });
  await expect(page.locator('main h1')).toHaveCount(1);
});

test('the sticky spine does not cover the first result after a letter jump', async ({ page }) => {
  // The filter spine is the page's only sticky element, pinned under the site
  // header. If its offset is wrong, the first row of results sits behind it —
  // which is exactly what a flat `top-16` produced on mobile.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/tags?letter=B');
  await page.waitForSelector('main h1', { timeout: 30_000 });
  await waitForAppReady(page);

  const firstCard = page.locator('a[href*="/tags/"]').last();
  await expect(firstCard).toBeVisible({ timeout: 15_000 });

  const covered = await firstCard.evaluate((el) => {
    const r = el.getBoundingClientRect();
    if (r.top < 0 || r.top > window.innerHeight) return false; // off-screen, not covered
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + 4);
    return !!hit && !el.contains(hit) && hit !== el;
  });
  expect(covered, 'a result is occluded by the sticky spine').toBe(false);
});

// One contract across every section/category and the specialist reference tools.
// Signed out: this must never depend on an admin's saved age affirmation.
test.describe('Knowledge layout and navigation consistency', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  const routes = [
    '/tags?q=consent',
    ...KNOWLEDGE_SECTIONS.map((section) => section.to),
    ...Object.keys(KNOWLEDGE_CATEGORY_PHOTOS).map((slug) => `/tags/c/${slug}`),
    '/tags/rights-by-country',
    '/tags/rights-by-country/sources',
    '/tags/rights-by-country/methodology',
    '/tags/rights-by-country/trans',
    '/tags/sti-guide',
    '/tags/interactions',
  ];

  for (const path of routes) {
    test(`${path} keeps section navigation, credited media and working introduction links`, async ({
      page,
    }) => {
      test.setTimeout(90_000);
      await page.goto(path);
      const nav = page.getByRole('navigation', { name: 'Knowledge sections', exact: true });
      await expect(nav.getByRole('link')).toHaveCount(KNOWLEDGE_SECTIONS.length, {
        timeout: 30_000,
      });
      await expect(page.locator('main h1')).toHaveCount(1);
      await expect(page.locator('main h1')).not.toHaveText('Knowledge', { timeout: 30_000 });
      const intro = page.locator('.knowledge-section-intro');
      const photo = (await intro.count())
        ? intro.locator('img').first()
        : page.locator('main img').first();
      await expect(photo).toBeVisible({ timeout: 30_000 });
      await expect
        .poll(
          () =>
            photo.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0),
          { timeout: 30_000 },
        )
        .toBe(true);
      const figure = photo.locator('xpath=ancestor::figure[1]');
      await expect(figure.locator('figcaption a').first()).toBeVisible();
      if (await intro.count()) {
        await expect
          .poll(() => intro.locator('a[href*="#"]').count(), { timeout: 30_000 })
          .toBeGreaterThan(0);
        const missingTargets = await intro.locator('a[href*="#"]').evaluateAll((links) =>
          links
            .filter((link) => {
              const url = new URL((link as HTMLAnchorElement).href);
              return (
                url.pathname === location.pathname &&
                url.hash &&
                !document.getElementById(decodeURIComponent(url.hash.slice(1)))
              );
            })
            .map((link) => link.getAttribute('href')),
        );
        expect(missingTargets).toEqual([]);
      }
      for (const width of [320, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await waitForAppReady(page);
        await expect
          .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
          .toBeLessThanOrEqual(0);
        if (path.startsWith('/tags?')) {
          const result = await new AxeBuilder({ page })
            .include('main')
            .withTags(WCAG_TAGS)
            .analyze();
          const blocking = result.violations.filter(
            (violation) => violation.impact === 'serious' || violation.impact === 'critical',
          );
          expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([]);
        }
      }
    });
  }
});

for (const guide of [
  {
    path: '/tags/interactions',
    rpc: 'substance_interaction_matrix',
    title: 'Drug interaction chart',
    target: '#checker-h',
  },
  {
    path: '/tags/sti-guide',
    rpc: 'sti_transmission_matrix',
    title: 'The STI guide',
    target: '#transmission-h',
  },
]) {
  test(`${guide.path} never links to a chart while its data is pending`, async ({ page }) => {
    test.setTimeout(60_000);
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(`**/rest/v1/rpc/${guide.rpc}`, async (route) => {
      const response = await route.fetch();
      await pending;
      await route.fulfill({ response });
    });
    await page.goto(guide.path);
    const intro = page.locator('.knowledge-section-intro');
    try {
      await expect(
        intro.getByRole('heading', { level: 1, name: guide.title, exact: true }),
      ).toBeVisible();
      await expect(intro.getByRole('link', { name: 'Health', exact: true })).toHaveAttribute(
        'href',
        '/tags/health',
      );
      await expect(intro.locator('a[href*="#"]')).toHaveCount(0);
    } finally {
      release();
    }
    await expect(intro.locator(`a[href$="${guide.target}"]`)).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(guide.target)).toBeAttached();
  });
}
