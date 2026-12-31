import { directoryRoute, directoryName } from '../scripts/ci/directory-fixture-routes.mjs';
import { test, expect, type Page } from '@playwright/test';

// Inlined rather than shared: every spec in this directory carries its own
// copy, and there is no helpers module to put it in.
const dismissCookieBanner = async (page: Page) => {
  await page
    .getByRole('button', { name: /accept all|necessary only/i })
    .first()
    .click({ timeout: 3000 })
    .catch(() => {});
};

/**
 * The subway singles — city, country, queer village, venue and event — after
 * the 2026-08 rebuild moved them onto `SinglePage`.
 *
 * `/villages/:slug` had NO end-to-end coverage at all before this file, which
 * is how it stayed on the legacy tab layout, behind an off-by-default flag,
 * with no safety gating, without anyone noticing.
 *
 * These assert structure and safety invariants, not copy — copy assertions on
 * a country page belong in `rights-safety.spec.ts`, which owns that surface.
 */

const ROUTES = [
  { path: '/city/berlin', name: 'Berlin', eyebrow: /City/ },
  { path: '/country/germany', name: 'Germany', eyebrow: /Country/, taskFirst: true },
  { path: '/villages/chueca', name: 'Chueca', eyebrow: /District/ },
  // Venue and event joined the singles after the geo three. The venue is one
  // of the 626 (2.7%) that actually have opening hours, so its OWNER module
  // renders; pick another and the `hours` section is legitimately absent.
  {
    path: directoryRoute('/venues/scum-and-villainy-cantina'),
    name: directoryName('Scum & Villainy'),
    eyebrow: /Venue/,
  },
  // The SPARSE venue, deliberately. Without a thin record in this list the
  // empty-section test above passes vacuously — every rich page fills its
  // sections. Lehighton has no hours, no amenities and no organisation, so it
  // is the page that exposed the empty "Access" heading.
  { path: directoryRoute('/venues/lehighton'), name: directoryName('Lehighton'), eyebrow: /Venue/ },
  // Organisations moved onto the same single as venues. DeMask is both — an
  // organisation (seller) that runs one venue — so the pair below is the case
  // the unified layout exists for: the same frame from either side.
  {
    path: directoryRoute('/organizations/demask'),
    name: directoryName('DeMask'),
    eyebrow: /Organization/,
  },
  // The venue row is spelled "Demask", the organisation "DeMask".
  { path: directoryRoute('/venues/demask'), name: directoryName('Demask'), eyebrow: /Venue/ },
  { path: '/events/kaohsiung-pride-2027', name: 'Kaohsiung Pride', eyebrow: /Event/ },
  // A genuinely PAST event, for the same reason `/venues/lehighton` is above:
  // without one the empty-section test never sees the state that 99.2% of the
  // corpus is in (39,795 of 40,119 live events have finished).
  //
  // The route above is the upcoming case. Use a slug other specs already pin:
  // CI's database is last night's sample, so a new slug is missing until the
  // next one.
  {
    path: '/events/denver-pridefest-2026',
    name: 'Denver PrideFest',
    eyebrow: /Event/,
  },
];

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.locator('article h1').first().waitFor({ state: 'visible', timeout: 30_000 });
  await dismissCookieBanner(page);
}

for (const route of ROUTES) {
  test.describe(route.path, () => {
    test('leads with a typographic masthead, not a photo hero', async ({ page }) => {
      await open(page, route.path);
      const h1 = page.locator('article h1').first();
      await expect(h1).toContainText(route.name);
      // The title is real text in the document flow. The 58vh image bed it
      // replaced put the name on a scrim over an <img>, which is the site's
      // only over-image contrast exception and was carrying a generated
      // texture on ~6% of cities.
      await expect(h1.locator('img')).toHaveCount(0);
      const fontFamily = await h1.evaluate((el) => getComputedStyle(el).fontFamily);
      expect(fontFamily.toLowerCase()).toContain('anton');
    });

    test('renders exactly one <h1>', async ({ page }) => {
      await open(page, route.path);
      // `DetailMasthead` owns the heading. The event page's photo hero used to
      // emit its own, so porting it without removing that would have produced
      // two — which `e2e/a11y-event-detail.spec.ts` fails on.
      await expect(page.locator('article h1')).toHaveCount(1);
    });

    test('no section renders as a bare heading with no content', async ({ page }) => {
      await open(page, route.path);
      // The station/section invariant catches a station pointing at nothing.
      // It CANNOT catch the inverse: a section whose component returns `null`
      // from its own body still renders its `<h2>`, so the id exists and the
      // rail looks healthy while the reader gets an empty heading.
      //
      // That shipped. `/venues/lehighton` served an "Access" heading with zero
      // characters under it because `VenueAmenities` self-hides and the
      // section had no `when` guard — on 91% of venues. This asserts the thing
      // the model cannot express.
      const empty = await page.evaluate(() =>
        [...document.querySelectorAll('article section[id]')]
          .filter((el) => {
            // EVERY heading is stripped, not just the first.
            //
            // This read `el.querySelector('h2')` and removed that one string,
            // which made the check defeatable by the very thing it should have
            // flagged: the event single's "Who's going" section rendered the
            // section h2 AND a second identical h2 from its own component, so
            // the duplicate's text survived the strip, counted as a body, and
            // the guard passed green on a section that was otherwise empty for
            // every signed-out reader on a past event (99.2% of events). A
            // section whose only content is headings has no body.
            const clone = el.cloneNode(true) as HTMLElement;
            clone.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach((h) => h.remove());
            const text = (clone.textContent ?? '').trim();
            if (text.length > 0) return false;
            // Text is not the only content. `VenuePhotos` renders a grid of
            // <img> and nothing else, so a textContent-only check flagged it —
            // a false positive that would have taught everyone to ignore this
            // assertion. Media and controls count as a body.
            //
            // Measured against `clone`, i.e. headings already removed: a
            // heading may carry its own icon (`<h2><ShieldCheck/>…</h2>`), and
            // counting that svg as a body would reintroduce the same blind
            // spot one layer down.
            return (
              clone.querySelectorAll('img, svg, video, canvas, iframe, picture, input').length === 0
            );
          })
          .map((el) => el.id),
      );

      expect(empty, `sections rendered with a heading and no body: ${empty.join(', ')}`).toEqual(
        [],
      );
    });

    test('every route-rail station points at a heading that exists', async ({ page }) => {
      await open(page, route.path);
      const stations = page.locator('nav a[href^="#"]');
      const count = await stations.count();
      // A single with fewer than two sections renders no rail at all.
      if (count === 0) {
        expect(await page.locator('main section[id]:has(> h2)').count()).toBeLessThan(2);
        return;
      }

      for (let i = 0; i < count; i++) {
        const href = await stations.nth(i).getAttribute('href');
        if (!href || href === '#') continue;
        const id = href.slice(1);
        // The station/section invariant: both lists are derived from the same
        // filtered array, so a station can never survive its section being
        // dropped for having no data.
        //
        // Attribute selector, not `#${id}`: the id comes from the page, and
        // `CSS.escape` does not exist in the Node side of a Playwright test —
        // only inside `page.evaluate`. An `[id="…"]` needs no escaping.
        await expect(page.locator(`[id="${id}"]`)).toHaveCount(1);
      }
    });

    test('supporting information stays available on a phone', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await open(page, route.path);
      if (route.path.startsWith('/villages/')) {
        await expect(page.getByTestId('single-rail')).toHaveCount(0);
        // The map sits below the fold on a phone, and EntityMap does not load
        // a map below the fold of an unscrolled page until the reader scrolls
        // (most of the page's mobile blocking time otherwise). Scroll to it the
        // way a reader would: "available on a phone" means it is there when you
        // get to it, not that it loads for readers who never do.
        await page.locator('#map').scrollIntoViewIfNeeded();
        await expect(page.locator('#map canvas')).toBeVisible({ timeout: 15_000 });
        await expect(
          page.locator('article').getByRole('link', { name: 'Correct this page' }),
        ).toBeVisible();
        return;
      }
      if (route.path.startsWith('/city/')) {
        // Cities put the map and safety in the opening on every viewport.
        await expect(page.getByTestId('single-rail')).toHaveCount(0);
        await expect(page.locator('article section[aria-label="Overview"]')).toBeVisible();
        return;
      }
      // "Every single works at 390px with the same modules in the same order,
      // stacked. No mobile-only cuts." A `hidden lg:block` rail would drop
      // the map, the facts and the provenance line on a phone.
      // By testid, not `article aside`: the rail is not the only <aside> in
      // the article. A signed-in visitor whose trip covers this destination
      // also gets TripCoveringBanner, and the e2e account accumulates exactly
      // such a trip every time trip-creation.spec.ts runs — so this assertion
      // became a strict-mode violation ("resolved to 2 elements") on
      // /city/berlin for every authenticated run, on every branch.
      if (route.path.startsWith('/events/')) {
        await expect(page.getByTestId('single-rail')).toHaveCount(0);
        await expect(page.getByTestId('event-actions')).toBeVisible();
        await expect(
          page.locator('article').getByRole('link', { name: 'Correct this page' }),
        ).toBeVisible();
      } else if ('taskFirst' in route && route.taskFirst) {
        await expect(page.getByTestId('single-rail')).toHaveCount(0);
        await expect(page.getByTestId('country-map')).toBeVisible();
        await expect(page.locator('#cities')).toBeVisible();
        await expect(page.locator('#travel')).toBeVisible();
        // Discovery-first order. This said `rights` third and has been failing
        // since the photo gallery landed in this same PR: the real order is
        // cities, travel, photos, rights, trans, venues, events, about, stats,
        // news — `rights` moved to FOURTH, it did not disappear.
        //
        // `rights` is now asserted separately rather than left to this slice,
        // which was the only thing guarding it. Correcting the slice alone
        // would have quietly stopped checking that a country page publishes a
        // legal section at all — the one section here that carries safety
        // weight.
        expect(
          await page
            .locator('article section[id]')
            .evaluateAll((els) => els.map((el) => el.id).slice(0, 3)),
        ).toEqual(['cities', 'travel', 'photos']);
        await expect(page.locator('#rights')).toHaveCount(1);
      } else if (/^\/(?:venues|organizations)\//.test(route.path)) {
        await expect(page.getByTestId('single-rail')).toHaveCount(0);
        if ((await page.locator('article section[id]').count()) > 1) {
          await expect(
            page.getByRole('navigation', { name: 'Sections', exact: true }),
          ).toBeVisible();
        }
        const location = page.locator('article #location');
        if (await location.count()) await expect(location).toBeVisible();
      } else {
        await expect(page.getByTestId('single-rail')).toBeVisible();
      }
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);
    });
  });
}

for (const path of [
  directoryRoute('/venues/scum-and-villainy-cantina'),
  directoryRoute('/organizations/demask'),
]) {
  test(`${path} keeps desktop section navigation without sidebar cards`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await open(page, path);
    await expect(page.getByTestId('single-rail')).toHaveCount(0);
    expect(await page.locator('article section[id]').count()).toBeGreaterThan(1);
    await expect(page.getByRole('navigation', { name: 'Sections', exact: true })).toBeVisible();
  });
}

test.describe('safety layer', () => {
  // The chromium project carries the admin storageState when CI has admin
  // credentials, so "anonymous" must be asked for. Without this the assertion
  // still passes — a signed-in visitor never sees the notice for ANY country —
  // but it passes for a reason that has nothing to do with the gate, and would
  // keep passing if the gate were deleted.
  test.use({ storageState: { cookies: [], origins: [] } });

  test('a village states gated content as a count, never as a list', async ({ page }) => {
    // Villages carried no safety layer at all before the rebuild: a district
    // in a criminalising country rendered exactly like one in Berlin. The
    // gated notice is anonymous-only and count-only.
    await open(page, '/villages/chueca');
    // …and the verdict tile is always present. It is labelled as the
    // country's legal record ("Legal equality · Spain"), not a local safety
    // rating, since the UX remediation of 2026-11-27.
    await expect(page.getByText(/^Legal equality · Spain$/)).toBeVisible();

    // This asserted the notice was ABSENT here until 2026-08-31, on the premise
    // that "Spain is not criminalising, so the notice must NOT appear". That
    // premise died with #3241, which made venue gating geographic OR
    // `category = 'cruising'` — so Chueca, which has cruising venues, now
    // correctly shows the notice. Prod is right and the assertion was stale:
    // it failed 13 consecutive polls across 3 retries, expected 0 received 1,
    // and was reproduced by hand against prod. It was not flaky, and it is the
    // same "third reader" shape as the release gate #3256 had to repair — #3241
    // updated the trigger and the country recompute, and neither this spec nor
    // that gate was on its list.
    //
    // Inverting it to `toHaveCount(1)` would just re-pin the same brittleness to
    // today's data: one re-categorised venue and it breaks again, and it would
    // NOT be testing the safety property. What actually matters is what the
    // notice may say. `gated_count_for_location` is a count-only RPC precisely
    // so an anonymous visitor cannot enumerate gated venues in a district — the
    // count is the whole point, and a leak here would out the places it exists
    // to protect. So: if the notice renders, it carries a number and no venue
    // name; if it does not render, there is nothing to leak.
    // The branch below can go vacuous if the notice stops rendering, so the
    // `Safety` assertion above is load-bearing as its positive control: it
    // proves the safety layer mounted, which makes an absent notice a real
    // absence rather than a page that never rendered. Without it this degrades
    // into the blank-page pass that `toHaveCount(0)` was always vulnerable to.
    const notice = page.getByText(/only shown to signed-in members/i);
    if ((await notice.count()) > 0) {
      await expect(notice.first()).toHaveText(/\d+/);
      // A count-only notice never names a place. `<a>` inside it would mean the
      // gate is describing exactly what it is hiding.
      await expect(notice.locator('a')).toHaveCount(0);
    }
  });

  test('no track colour appears on the safety verdict', async ({ page }) => {
    await open(page, '/city/berlin');
    // Scoped to the verdict, NOT the whole rail: the route rail sits in the
    // same column and legitimately carries its line's colour. The rule is that
    // track colours never encode a STATE — "they must not reach the equality
    // scale or any risk badge".
    const verdict = page.getByTestId('geo-safety-verdict').first();
    await expect(verdict).toBeVisible();
    const html = await verdict.evaluate((el) => el.outerHTML);
    expect(html).not.toMatch(/track-(pink|blue|green|yellow)/);
  });
});

test.describe('city travel options', () => {
  test('opens real travel options without the removed metro panel', async ({ page }) => {
    await open(page, '/city/berlin#travel');
    await expect(page.locator('button[aria-controls="travel-detail"]')).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await page.locator('#travel').scrollIntoViewIfNeeded();
    const travel = page.locator('#travel-detail');
    await expect(travel).toBeVisible();
    await expect(travel.getByText(/^Flights(?: from .+)?$/, { exact: true })).toBeVisible();
    await expect(travel.getByText('U7', { exact: true })).toHaveCount(0);
  });

  test('renders nothing for a city with no network rather than a fake one', async ({ page }) => {
    // 309 of ~3,070 cities have generated geometry. The homepage card falls
    // back to a template squiggle so its grid has no holes; on a single, under
    // a heading about getting around, that squiggle would be a false claim.
    // Edinburgh is a real, well-populated city WITH trams that OSM did not
    // yield a usable relation set for — so it exercises the gate rather than a
    // thin-data page that might not render a travel section at all.
    //
    // This was `/city/zurich` until 2026-09-06, and it passed for the WRONG
    // REASON. That slug resolved to a duplicate `cities` row filed under the
    // United States — Zurich, Kansas — which has no network because it is a
    // village of 100 people, not because OSM failed on Swiss Zürich. Merging
    // that row away (20320201100400) repointed the slug at the real Zürich,
    // which has a tram network in the geometry under the key `zuerich`, and the
    // test went red. The premise had been false all along.
    //
    // Hence the `#travel` assertion below: the comment above has always claimed
    // this page renders a travel section, and nothing checked it. Without that
    // control the test also passes on a page with no travel section at all,
    // which is exactly how the Kansas village satisfied it for months.
    await open(page, '/city/edinburgh#travel');
    await expect(
      page.locator('#travel'),
      'no travel section — the network gate is not being exercised at all',
    ).toHaveCount(1);
    await expect(page.getByText('Lines', { exact: true })).toHaveCount(0);
    for (const mode of ['Metro network', 'Light rail network', 'Tram network']) {
      await expect(page.getByText(mode, { exact: true })).toHaveCount(0);
    }
  });
});

test('country section navigation opens travel options', async ({ page }) => {
  await open(page, '/country/germany');
  await expect(page.locator('#travel-detail')).toBeHidden();
  await page.locator('article nav a[href="#travel"]').click();
  await expect(page.locator('#travel-detail')).toBeVisible();
  await expect(page.locator('button[aria-controls="travel-detail"]')).toHaveAttribute(
    'aria-expanded',
    'true',
  );
});
