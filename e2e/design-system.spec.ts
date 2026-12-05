import { test, expect, type Page } from '@playwright/test';
import { neutralizeVisitorGeo } from './support/visitorGeo';

/**
 * Design system enforcement tests (subway-map rebrand 2026-08, softened
 * 2026-08-17).
 *
 * Verify the semantic radius ladder (26/18/12/9 — "nothing square"), the
 * elevation rule (one soft shadow at rest, a deeper one on .card-lift hover,
 * and NO container border), fonts (Anton + DM Sans, no Inter), and that
 * public pages only ever paint sanctioned color (ink/paper/frame + the four
 * track colors + destructive).
 *
 * Two assertions in here are the inverse of what they said before the soft
 * re-skin — cards now HAVE a rest shadow and DO NOT have a border. If you are
 * reading this because one of them failed, check whether the design system
 * changed under you before changing the component.
 *
 * Radius assertions resolve --radius-{container,element,badge} through a probe
 * element at runtime instead of hardcoding px. They used to assert 16/8/4
 * literally, which silently went stale the moment a design pass re-tuned the
 * trio (the PHOTOCOPY rebrand moved it to 8/4/0 and broke four of these tests).
 * The trio is also runtime-overridable via /admin/design, so a literal can
 * never be the source of truth. What these tests actually guard is that
 * cards/buttons/dialogs/badges each consume the RIGHT tier, not any value.
 *
 * WHERE THIS RUNS. Everything here except the `visual snapshots` block is
 * PR-BLOCKING: .github/workflows/e2e-pr.yml runs
 *   npx playwright test e2e/design-system.spec.ts --grep-invert "visual snapshots"
 * against localhost:4173 on every PR. Only the snapshot block is nightly-only,
 * because it needs CI-generated baselines. This header previously claimed the
 * whole spec was nightly-only and used that to explain why a breakage reached
 * main — the claim was wrong, so treat a failure here as blocking, not as
 * something that can be sorted out later.
 */

const dismissCookieBanner = async (page) => {
  await page
    .getByRole('button', { name: /accept all|necessary only/i })
    .first()
    .click({ timeout: 3000 })
    .catch(() => {});
};

/**
 * Resolve a radius token to the px the browser actually computes.
 *
 * These tests used to do `${parseFloat(token) * 16}px`, which assumes the token
 * is authored in rem. It is not unit-agnostic and it is not override-safe:
 * a pill badge (`--radius-badge: 9999px`) evaluates to `159984px` and fails,
 * so the trio simply could not express a px value. That arithmetic is also
 * where the button test's `px >= 9999` escape hatch came from — it was papering
 * over this bug for `rounded-full` rather than allowing a real exception.
 *
 * Handing `var(--token)` to a probe element lets the engine do the conversion:
 * correct for rem, px, and anything added later, and it still reflects a
 * runtime override injected by /admin/design.
 */
const resolveRadius = (page, token: string): Promise<string> =>
  page.evaluate((name) => {
    const probe = document.createElement('div');
    probe.style.position = 'absolute';
    probe.style.visibility = 'hidden';
    probe.style.borderRadius = `var(${name})`;
    document.documentElement.appendChild(probe);
    const value = getComputedStyle(probe).borderRadius;
    probe.remove();
    return value;
  }, token);

test.describe('design system: semantic radius (token-derived)', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    // BEFORE the goto. /events applies a "Near you" city filter from
    // Cloudflare's geo on mount, and the runner's own location decides whether
    // this block has any cards to measure at all — the 2026-09-10 nightly ran
    // from Dulles Town Center, VA, which has zero upcoming events, and all
    // three card guards failed with "element(s) not found" against a page that
    // was rendering its empty state. See e2e/support/visitorGeo.ts.
    await neutralizeVisitorGeo(page);
    await page.goto('/events');
    // Wait for the app to paint, not for the network to fall idle. These guards
    // read computed styles under #root, and `networkidle` (500ms of zero
    // requests) never settles on pages with maps, lazy images and analytics —
    // all four timed out against production.
    await page.waitForSelector('#root *', { state: 'attached', timeout: 15_000 });
    await dismissCookieBanner(page);
    await page.waitForTimeout(500);
  });

  // Assertions read the token rather than a literal px value: the semantic trio
  // is re-tuned by design passes (and is runtime-overridable via /admin/design),
  // so hardcoding the px froze these tests at the 16/4px era and they went stale.
  // `[data-slot="card"]` and NOT `.bg-card`. The latter is a utility, not the
  // component: the soft re-skin put `bg-card` on ~70 more elements, so "the
  // first .bg-card on the page" stopped meaning "a Card" and began resolving
  // differently under the dev server and the CI build — these three guards
  // failed against an element that was never a card.
  test('cards use --radius-container', async ({ page }) => {
    const card = page.locator('[data-slot="card"]').first();
    await expect(card).toBeVisible();
    const radius = await card.evaluate((el) => getComputedStyle(el).borderRadius);
    expect(radius).toBe(await resolveRadius(page, '--radius-container'));
  });

  // Both of these INVERTED with the 2026-08-17 soft re-skin, and the pair has
  // to be read together. The old suite asserted a card has no shadow at rest
  // and a 3px ink border — correct while the cage was what separated a card
  // from a paper page. The cage is gone, so the rest shadow is now
  // load-bearing: a card with neither border nor shadow is invisible against
  // a page just 1.12:1 away from it.
  test('cards carry the soft elevation at rest', async ({ page }) => {
    const card = page.locator('[data-slot="card"]').first();
    await expect(card).toBeVisible();
    const shadow = await card.evaluate((el) => getComputedStyle(el).boxShadow);
    expect(shadow).not.toBe('none');
    // 0 16px 40px — offset and blur identify the token; the colour serialises
    // as rgba(...) and is not worth pinning.
    expect(shadow).toMatch(/0px 16px 40px/);
  });

  test('cards have no frame (surfaces without cages)', async ({ page }) => {
    const card = page.locator('[data-slot="card"]').first();
    await expect(card).toBeVisible();
    const width = await card.evaluate((el) => getComputedStyle(el).borderTopWidth);
    expect(width).toBe('0px');
  });

  test('interactive cards lift with a deeper soft shadow on hover', async ({ page }) => {
    // Zero elements => explicit skip, never a vacuous pass.
    const probe = page.locator('.card-lift, .card-lift-sm').first();
    if ((await probe.count()) === 0) {
      test.skip(true, 'no .card-lift on /events');
      return;
    }
    await probe.hover();
    await page.waitForTimeout(200);
    const shadow = await probe.evaluate((el) => getComputedStyle(el).boxShadow);
    expect(shadow).toMatch(/0px 12px 30px/);
  });

  // The chip moved from --radius-badge (9px) to --radius-element (12px) in
  // the soft re-skin: the design system's badge rank is for count marks and
  // swatches, and the mocks draw chips at 12. This probe selected on
  // `[class*="badge"]`, which the Badge component no longer emits — so it
  // would now match nothing and pass vacuously, which this file's own header
  // calls out as the failure mode to avoid. The radius contract for Badge is
  // asserted directly on the component in
  // src/components/ui/__tests__/token-compliance.test.tsx instead, where the
  // selector cannot rot.
  test('chips consume a semantic radius token', async ({ page }) => {
    const chip = page.locator('main [class*="rounded-element"]').first();
    if ((await chip.count()) === 0) {
      test.skip(true, 'no chip on /events');
      return;
    }
    const radius = await chip.evaluate((el) => getComputedStyle(el).borderRadius);
    expect(radius).toBe(await resolveRadius(page, '--radius-element'));
  });
});

test.describe('design system: buttons', () => {
  test('app buttons use --radius-element', async ({ page }) => {
    await page.goto('/events');
    // Wait for the app to paint, not for the network to fall idle. These guards
    // read computed styles under #root, and `networkidle` (500ms of zero
    // requests) never settles on pages with maps, lazy images and analytics —
    // all four timed out against production.
    await page.waitForSelector('#root *', { state: 'attached', timeout: 15_000 });
    await dismissCookieBanner(page);
    await page.waitForTimeout(300);
    // Target app buttons inside main content, not third-party banners.
    // Skip avatars / round dots (rounded-full → very large px).
    const btn = page.locator('main button, header button').filter({ hasNotText: '' }).first();
    if ((await btn.count()) > 0) {
      await expect(btn).toBeVisible();
      const radius = await btn.evaluate((el) => getComputedStyle(el).borderRadius);
      // `rounded-full` is a sanctioned escape hatch for icon/avatar buttons, so
      // accept either. This used to be spelled `px >= 9999`, which was really
      // compensating for the rem-only arithmetic rather than allowing a pill —
      // it would also have silently accepted a genuinely wrong large radius.
      const element = await resolveRadius(page, '--radius-element');
      expect([element, '9999px']).toContain(radius);
    }
  });
});

test.describe('design system: panel rank', () => {
  // THIS TEST EXISTS BECAUSE THE DIALOG ONE BELOW COULD NOT SEE A REAL DEFECT.
  //
  // `dialog uses --radius-panel` was nested in two `if`s — one for a "Sign in"
  // trigger, one for the dialog itself — so it passed having asserted nothing
  // whenever either was absent. On CI that is always: the chromium project loads
  // an admin `storageState` when E2E_ADMIN_* are set, so /trips has no sign-in
  // button at all and the assertion never ran. Meanwhile every Radix dialog,
  // sheet and alert-dialog was painting at 18px (`--radius-container`) instead
  // of 26px, because the unlayered fallback block in index.css outranks
  // Tailwind's layered `rounded-panel` utility regardless of specificity.
  //
  // So the contract is asserted here on something that is present in BOTH auth
  // states and needs nothing opened, with a positive control: "every panel
  // resolves correctly" is equally true of a page containing no panels, which is
  // precisely how the defect survived.
  test('an element that asks for rounded-panel gets --radius-panel', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    let checked = 0;
    let panel = '';
    for (const route of ['/', '/about', '/venues']) {
      await page.goto(route);
      await page.waitForSelector('#root *', { state: 'attached', timeout: 15_000 });
      await dismissCookieBanner(page);
      await page.waitForTimeout(250);
      if (!panel) panel = await resolveRadius(page, '--radius-panel');
      // ONE evaluate per route, not one per element. Walking them with
      // `locator.nth(i).evaluate()` re-resolves the locator every iteration and
      // blew the 30s test budget on the homepage alone.
      //
      // Elements smaller than twice the radius are skipped: a border radius is
      // clamped to half the short side, so a 24px-tall chip carrying
      // `rounded-panel` legitimately computes 12px and is not a defect. That
      // clamp is also why the dialog's 18px needed corroborating from pixels
      // before it was believed.
      const measured = await page.evaluate(() => {
        const out: { radius: string; cls: string }[] = [];
        for (const el of document.querySelectorAll('[class~="rounded-panel"]')) {
          const b = el.getBoundingClientRect();
          if (Math.min(b.width, b.height) < 64) continue;
          out.push({
            radius: getComputedStyle(el).borderRadius,
            cls: String(el.className || '').slice(0, 70),
          });
        }
        return out;
      });
      for (const m of measured) {
        expect(m.radius, `rounded-panel on ${route} resolved to ${m.radius} (${m.cls})`).toBe(
          panel,
        );
        checked += 1;
      }
    }
    expect(
      checked,
      'no element carrying rounded-panel was found on any probed route, so this contract was ' +
        'not checked — the assertions above are vacuous, not passing',
    ).toBeGreaterThan(0);
  });
});

test.describe('design system: dialog', () => {
  // Forced ANONYMOUS, and that is the whole reason this test ever ran at all.
  // playwright.config.ts attaches `storageState` whenever E2E_ADMIN_* is set,
  // and e2e-pr.yml sets both — so in CI the run was signed in, `/trips` showed
  // no "Sign in" button, and the two `if (count > 0)` guards below meant the
  // test passed having opened no dialog and measured nothing. It reported green
  // through the entire window in which every dialog on the site rendered at
  // --radius-container instead of --radius-panel (unlayered :where() fallback
  // in index.css beating `rounded-panel`, fixed 2026-10-13). Pinning an empty
  // storageState makes both environments measure the same thing, which is what
  // lets the assertions below be unconditional.
  test.use({ storageState: { cookies: [], origins: [] } });

  test('dialog uses --radius-panel', async ({ page }) => {
    await page.goto('/trips');
    // Wait for the app to paint, not for the network to fall idle. These guards
    // read computed styles under #root, and `networkidle` (500ms of zero
    // requests) never settles on pages with maps, lazy images and analytics —
    // all four timed out against production.
    await page.waitForSelector('#root *', { state: 'attached', timeout: 15_000 });
    await dismissCookieBanner(page);
    await page.waitForTimeout(300);
    // Positive controls, not politeness: each of these used to be an `if` that
    // skipped the assertion, so "no dialog" and "correct dialog" were the same
    // green. Assert the dialog opened BEFORE trusting anything measured on it.
    const signInBtn = page.getByRole('button', { name: /sign in/i }).first();
    await expect(signInBtn).toBeVisible();
    await signInBtn.click();

    const dialog = page.getByRole('dialog').first();
    await expect(dialog).toBeVisible();

    const measured = await dialog.evaluate((el) => {
      // `getByRole('dialog')` IS the styled panel (Radix puts role=dialog on
      // DialogContent). The old `querySelector('[class*="dialog"]')` child hunt
      // matched nothing — verified on prod — and only ever fell through to the
      // element itself, so it was noise hiding the fact that the panel was the
      // thing being read all along.
      const style = getComputedStyle(el);
      return { radius: style.borderRadius, className: String(el.className) };
    });

    // The panel must declare the shape utility, not merely happen to compute
    // the right value: with the class present and a fallback rule overriding
    // it, the px was wrong; with the class absent and the fallback supplying
    // 26px by luck, the px would be right and the contract still broken.
    expect(measured.className).toContain('rounded-panel');
    expect(measured.radius).toBe(await resolveRadius(page, '--radius-panel'));
  });
});

test.describe('design system: typography', () => {
  test('Anton display + DM Sans body, no Inter', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('#root *', { state: 'attached', timeout: 15_000 });
    await dismissCookieBanner(page);

    // This suite runs against PRODUCTION (playwright.config.ts baseURL), so on
    // the PR that introduces the subway-map rebrand it necessarily runs against
    // the previous build and would block the very deploy that makes it true.
    // Gate on a token that exists only in the new system rather than skipping
    // blind: once the build is live the assertions below arm automatically, and
    // if the rebrand is ever reverted this reports a skip with the reason
    // instead of silently passing.
    const rebranded = await page.evaluate(
      () => !!getComputedStyle(document.documentElement).getPropertyValue('--track-pink').trim(),
    );
    if (!rebranded) {
      test.skip(true, 'production is still serving the pre-subway-map build (no --track-pink)');
      return;
    }

    const fonts = await page.evaluate(() => ({
      body: getComputedStyle(document.body).fontFamily,
      display: getComputedStyle(document.documentElement).getPropertyValue('--font-display').trim(),
    }));
    expect(fonts.body.toLowerCase()).toContain('dm sans');
    expect(fonts.display.toLowerCase()).toContain('anton');
    const loadedFonts = await page.evaluate(async () => {
      const faces = ['400 16px "DM Sans"', '700 16px "DM Sans"', '400 32px "Anton"'];
      await Promise.all(faces.map((face) => document.fonts.load(face, 'Zürich Łódź')));
      return faces.map((face) => document.fonts.check(face, 'Zürich Łódź'));
    });
    expect(loadedFonts).toEqual([true, true, true]);
    await expect(
      page.locator(
        'link[rel="preload"][as="font"][href="/fonts/dm-sans/dm-sans-latin-wght-normal.woff2"]',
      ),
    ).toHaveCount(1);
    const hasInter = await page.evaluate(() => {
      for (const sheet of Array.from(document.styleSheets)) {
        try {
          for (const rule of sheet.cssRules) {
            if (
              rule instanceof CSSFontFaceRule &&
              /inter/i.test(rule.style.getPropertyValue('font-family'))
            )
              return true;
          }
        } catch {
          /* cross-origin */
        }
      }
      return false;
    });
    expect(hasInter).toBe(false);
  });

  test('no Plus Jakarta Sans in font stack', async ({ page }) => {
    await page.goto('/');
    // Wait for the app to paint, not for the network to fall idle. These guards
    // read computed styles under #root, and `networkidle` (500ms of zero
    // requests) never settles on pages with maps, lazy images and analytics —
    // all four timed out against production.
    await page.waitForSelector('#root *', { state: 'attached', timeout: 15_000 });
    await dismissCookieBanner(page);
    // Check that Plus Jakarta Sans is not declared anywhere
    const hasJakarta = await page.evaluate(() => {
      const sheets = Array.from(document.styleSheets);
      for (const sheet of sheets) {
        try {
          for (const rule of sheet.cssRules) {
            if (rule.cssText?.toLowerCase().includes('jakarta')) return true;
          }
        } catch {
          /* cross-origin */
        }
      }
      return false;
    });
    expect(hasJakarta).toBe(false);
  });
});

/**
 * PASTE-UP ink guard (replaced the old "no chromatic backgrounds ≤ 5" budget).
 *
 * The previous version counted every element whose background saturation
 * exceeded 0.15 and allowed up to five of them. That made sense while the app
 * was strictly monochrome, but it has two holes: it permits five arbitrary
 * rogue hues (it never looked at WHICH colour), and it fails outright the
 * moment legitimate brand ink lands.
 *
 * This replacement is strictly stronger in both directions. It reads the
 * sanctioned palette off the live document — so it can never go stale when the
 * tokens are re-tuned, and it keeps working when /admin/design overrides them
 * at runtime — and then requires EVERY saturated background on the page to be
 * one of those values. The numeric budget is gone: one unsanctioned hue fails.
 *
 * The allowlist is the four track colors (plus their deprecated PASTE-UP
 * aliases, which resolve to the same values) plus --destructive. It deliberately
 * does NOT include the locked functional palettes (trip-safety traffic light,
 * equality scale, map layers) because none of them render on these four routes;
 * if one ever does, add it here explicitly rather than widening the tolerance.
 */
const SANCTIONED_TOKENS = [
  'track-pink',
  'track-blue',
  'track-green',
  'track-yellow',
  'spot',
  'ink-blue',
  'ink-over',
  'destructive',
];

test.describe('design system: sanctioned ink only', () => {
  // /news excluded — news cards may have category images with chromatic content
  //
  // /map covers the map CHROME only. The canvas is a <canvas>, so none of the
  // basemap, the pins or the cluster donuts have DOM backgrounds for this
  // sweep to read — that half is gated by the unit test in
  // src/components/map/__tests__/mapPalette.test.ts. Do not read a green run
  // here as "the map is on-palette"; it means the panels over it are.
  //
  // /about earns its place: since the subway redesign it is the most
  // track-colour-dense page on the site — a five-line index showing all four
  // tracks at once, plus the only sanctioned `.intersection-gradient`. If any
  // page is going to drift an unsanctioned hue in, it is this one.
  // /tags and a tag page join the sweep with the 2026-08 glossary rebuild:
  // both were pre-rebrand (rgba gradients, rounded containers, a lucide-only
  // surface) and neither was in any design guard, so the whole rebuild would
  // otherwise ship with no automated check that it stayed on-system.
  //
  // /marketplace joins it with the M-line rebuild, and it had been outside this
  // sweep entirely — which is how the app's LARGEST grid ran for months with
  // cards that both hover-tinted and cast the hard shadow. Its only saturated
  // fills are the M-yellow bullet, the yellow count rule and the ink-filled
  // active department station; product photography arrives in <img>, not as a
  // background, so it is invisible to this sweep (unlike /news, which is
  // excluded because its category images are backgrounds).
  const publicPages = [
    '/',
    '/events',
    '/venues',
    '/hotels',
    '/map',
    '/about',
    '/tags',
    '/tags/lesbian',
    '/marketplace',
    // The three geo singles, added with their 2026-08 subway rebuild. The city
    // one is load-bearing here: /city/berlin is the only public page that
    // renders the four-track network diagram, so it is where an unsanctioned
    // hue would first appear.
    '/city/berlin',
    '/country/germany',
    '/villages/chueca',
    '/venues/scum-and-villainy-cantina',
    '/events/capital-pride-ottawa-2026',
  ];

  /**
   * Per-route additions to the allowlist above, as raw hex.
   *
   * The comment on SANCTIONED_TOKENS says the locked functional palettes are
   * excluded "because none of them render on these four routes; if one ever
   * does, add it here explicitly rather than widening the tolerance." Adding the
   * geo singles made that day arrive: a country page states a legal risk
   * verdict, so it renders the trip-safety TRAFFIC LIGHT — a user-locked
   * exception whose only source of truth is `src/hooks/useRiskVisual.ts`, the one
   * module ESLint allows raw hex in — and the equality tier scale from
   * `src/utils/equalityScore.ts`.
   *
   * Scoped per route on purpose. These hues mean "danger" and "how equal is this
   * place"; letting them through globally would allow an amber tint onto
   * /marketplace, where it would mean nothing at all. A city or village page can
   * show the same verdict tile, so all three geo routes get the same allowance.
   *
   * Light-mode values only — the site has no dark mode.
   */
  const RISK_PALETTE = [
    // useRiskVisual: bg / fg / border for low | moderate | high | critical
    '#ecfdf5',
    '#fffbeb',
    '#fef2f2',
    '#047857',
    '#92400e',
    '#b91c1c',
    '#7f1d1d',
    '#a7f3d0',
    '#fcd34d',
    '#fca5a5',
    '#dc2626',
  ];
  const EQUALITY_PALETTE = [
    // equalityScore: TIER_LABEL_COLOR + TIER_RING_COLOR
    '#15803d',
    '#22c55e',
    '#65a30d',
    '#84cc16',
    '#ca8a04',
    '#eab308',
    '#ea580c',
    '#f97316',
    '#ef4444',
    '#dc2626',
    '#dcfce7',
    '#ecfccb',
    '#fef9c3',
    '#fff7ed',
    '#fef2f2',
    '#6b7280',
    '#d1d5db',
    '#f3f4f6',
  ];
  const EXTRA_SANCTIONED: Record<string, string[]> = {
    '/city/berlin': [...RISK_PALETTE, ...EQUALITY_PALETTE],
    '/country/germany': [...RISK_PALETTE, ...EQUALITY_PALETTE],
    '/villages/chueca': [...RISK_PALETTE, ...EQUALITY_PALETTE],
    // Venue and event both render `SafetyAlertBanner` from their country.
    '/venues/scum-and-villainy-cantina': [...RISK_PALETTE, ...EQUALITY_PALETTE],
    '/events/capital-pride-ottawa-2026': [...RISK_PALETTE, ...EQUALITY_PALETTE],
  };

  // What counts as "this page has rendered its chrome".
  //
  // `#root *` is a weak signal: its first match is often the toast container,
  // which exists long before any content does — so the sweep can run against
  // an essentially empty page and pass having measured nothing. For /map we
  // wait for the bar, i.e. the exact thing this test measures.
  //
  // Measured on production: goto(load) 2.5s, bar attached +2.4s, ~5s total —
  // so the 15s budget was never the constraint and the extra headroom below is
  // for a loaded CI runner, not for a known slowness. If /map ever does take
  // 30s, that is a real regression and should fail.
  const readySelector = (path: string) => (path === '/map' ? '[data-testid=map-bar]' : '#root *');

  /**
   * Wait for the page's CSS animations and transitions to SETTLE before reading
   * a colour off it.
   *
   * A FIXED WAIT CANNOT DO THIS, and the 500 ms one that used to sit here is
   * what made this guard flaky. `.intent-station-ring` (IntentMap, on `/`)
   * carries `transition-colors` plus `group-hover:bg-foreground` and
   * `group-focus-within:bg-foreground`, so whenever its group holds hover or
   * focus the ring interpolates FROM its track colour TOWARD ink — and a read
   * at a fixed offset lands part-way along that ramp.
   *
   * BOTH ENDPOINTS PASS; ONLY THE MIDDLE FAILS, which is what makes this a
   * flake rather than a finding. Settled ink `rgb(17, 17, 17)` has saturation
   * 0.000 and is skipped by the `<= 0.15` achromatic rule below; the settled
   * track colour is sanctioned by name. The two values CI actually sampled,
   * `rgb(39, 35, 15)` and `rgb(28, 26, 16)`, are both a hair off ink with a
   * yellow cast — saturation 0.615 and 0.429, so both clear the threshold and
   * neither matches a token. That they DIFFER between two runs of the same
   * commit is the proof it is a transient: a real rogue fill is the same colour
   * every time. It failed `/` on two unrelated PRs within a minute of each
   * other, having passed one of those same branches fourteen minutes earlier.
   *
   * This guard is about the SETTLED design, so it must read the settled value.
   *
   * INFINITE ANIMATIONS ARE EXCLUDED, and that is load-bearing rather than
   * tidy: `a.finished` on an `iterations: Infinity` animation never resolves,
   * and this repo ships one on every skeleton (the sanctioned functional
   * pulse). Awaiting those would hang here instead of failing, which is the
   * worse outcome — a hang reads as a slow runner.
   *
   * The whole wait is capped, so an animation that never completes costs a
   * slightly-early read rather than a timed-out test, and the old fixed delay
   * survives as the floor.
   */
  const settleAnimations = async (page: Page) => {
    await page.evaluate(async (capMs: number) => {
      const finite = document.getAnimations().filter((a) => {
        const iterations = a.effect?.getTiming().iterations;
        return iterations !== Infinity;
      });
      const settled = Promise.all(finite.map((a) => a.finished.catch(() => undefined)));
      await Promise.race([settled, new Promise((r) => setTimeout(r, capMs))]);
    }, 4000);
    // A transition started BY the settle above (a hover state released, a
    // layout shift) gets one more frame-ish to land.
    await page.waitForTimeout(500);
  };

  for (const path of publicPages) {
    test(`only sanctioned brand ink on ${path}`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(path);
      await page.waitForSelector(readySelector(path), {
        state: 'attached',
        timeout: path === '/map' ? 30_000 : 15_000,
      });
      await dismissCookieBanner(page);
      await settleAnimations(page);

      const rogue = await page.evaluate(
        ([tokens, extraHex]: [string[], string[]]) => {
          const root = document.documentElement;

          // Resolve each token's HSL triple to rgb the way the browser does,
          // by letting the browser do it. Reading the raw "330 95% 55%" and
          // converting by hand would re-implement (and could disagree with)
          // the engine's own rounding.
          // Normalise ANY computed background to [r,g,b,a] by painting it on a
          // canvas and reading the pixel back.
          //
          // Regex-parsing the serialisation looks simpler and is a trap. A real
          // page returns at least three forms: plain `rgb(…)`, `color(srgb … / a)`
          // from a Tailwind v4 opacity modifier, and `oklab(… / a)` from the same
          // modifier on a different token — and the browser is free to add more.
          // An earlier draft of this guard matched only `rgb(…)` and silently
          // SKIPPED everything else, which meant a rogue hue behind `/50` sailed
          // through a green test. Handing the string to the engine that produced
          // it converts every colour space correctly, needs no maintenance, and
          // cannot drift.
          const canvas = document.createElement('canvas');
          canvas.width = 1;
          canvas.height = 1;
          const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
          const parse = (css: string): [number, number, number, number] | null => {
            ctx.clearRect(0, 0, 1, 1);
            // An unparseable value leaves fillStyle at its previous setting, so
            // set a known sentinel first and detect "nothing happened".
            ctx.fillStyle = '#000000';
            ctx.fillStyle = css;
            if (
              ctx.fillStyle === '#000000' &&
              !/^(#000000|black|rgb\(0, 0, 0\))$/.test(css.trim())
            ) {
              return null;
            }
            ctx.fillRect(0, 0, 1, 1);
            const d = ctx.getImageData(0, 0, 1, 1).data;
            return [d[0], d[1], d[2], d[3] / 255];
          };

          const probe = document.createElement('div');
          probe.style.position = 'absolute';
          probe.style.visibility = 'hidden';
          root.appendChild(probe);
          const sanctioned = new Set<string>();
          for (const t of tokens) {
            const raw = getComputedStyle(root).getPropertyValue(`--${t}`).trim();
            if (!raw) continue;
            probe.style.backgroundColor = `hsl(${raw})`;
            const resolved = parse(getComputedStyle(probe).backgroundColor);
            if (resolved) sanctioned.add(`${resolved[0]},${resolved[1]},${resolved[2]}`);
          }
          probe.remove();

          const saturation = (r: number, g: number, b: number) => {
            const max = Math.max(r, g, b);
            const min = Math.min(r, g, b);
            return max === 0 ? 0 : (max - min) / max;
          };

          // Per-route additions (locked functional palettes) arrive as raw hex
          // rather than as tokens: they are not CSS variables, and their source
          // of truth is the TS module that owns them.
          for (const hex of extraHex) {
            const m = /^#(..)(..)(..)$/.exec(hex);
            if (m) sanctioned.add([1, 2, 3].map((i) => parseInt(m[i], 16)).join(','));
          }

          // A few channels of slack: an ink can arrive through a Tailwind opacity
          // modifier or a color-mix, both of which can shift the last bit.
          const NEAR = 4;
          const isSanctioned = (r: number, g: number, b: number) => {
            for (const s of sanctioned) {
              const [sr, sg, sb] = s.split(',').map(Number);
              if (
                Math.abs(r - sr) <= NEAR &&
                Math.abs(g - sg) <= NEAR &&
                Math.abs(b - sb) <= NEAR
              ) {
                return true;
              }
            }
            return false;
          };

          const offenders: string[] = [];
          let unparsed = 0;
          const els = document.querySelectorAll('#root *, header *, main *, footer *');
          for (const el of els) {
            const bg = getComputedStyle(el).backgroundColor;
            if (bg === 'transparent' || bg === 'rgba(0, 0, 0, 0)') continue;
            const parsed = parse(bg);
            // A colour space this guard cannot read is a hole, not a pass —
            // surface it instead of skipping silently.
            if (!parsed) {
              unparsed++;
              continue;
            }
            const [r, g, b, a] = parsed;
            if (a === 0) continue;
            if (saturation(r, g, b) <= 0.15) continue;
            if (isSanctioned(r, g, b)) continue;
            const tag = el.tagName.toLowerCase();
            const cls = (el.getAttribute('class') ?? '').slice(0, 80);
            offenders.push(`${bg} on <${tag} class="${cls}">`);
          }
          return { offenders: [...new Set(offenders)], sanctioned: [...sanctioned], unparsed };
        },
        [SANCTIONED_TOKENS, EXTRA_SANCTIONED[path] ?? []] as [string[], string[]],
      );

      expect(
        rogue.sanctioned.length,
        'no brand ink tokens resolved — the palette probe is broken, not the page',
      ).toBeGreaterThan(0);

      expect(
        rogue.unparsed,
        `${rogue.unparsed} background(s) used a colour space this guard cannot parse, so they ` +
          'were never checked. Teach parse() the new serialisation rather than letting the ' +
          'hole widen.',
      ).toBe(0);

      expect(
        rogue.offenders,
        `Unsanctioned chromatic backgrounds on ${path}. Every saturated fill must be ` +
          `one of --${SANCTIONED_TOKENS.join(' / --')}. Resolved ink: ` +
          `${rogue.sanctioned.join(' | ')}.\n${rogue.offenders.join('\n')}`,
      ).toEqual([]);
    });
  }
});

/* The PASTE-UP border/line budget was DELETED with the subway-map rebrand:
   3px ink borders are now the system's core idiom (every card, button and
   board row wears one), so a border count is no longer a smell metric. */

test.describe('design system: visual snapshots', () => {
  test('homepage above fold', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('main', { timeout: 30_000 }).catch(() => {});
    await dismissCookieBanner(page);
    await page.waitForTimeout(1000);
    // Keep the discovery hero and navigation visible. Mask the data-backed
    // bands below, whose city and listing content can change between runs.
    await expect(page).toHaveScreenshot('home-desktop.png', {
      mask: [
        page.locator('[aria-label="Cookie settings"]'),
        page.locator('[aria-label="Contribute to Queer Guide"]'),
        page.locator('main section:first-of-type'),
        page.locator('main section:nth-of-type(2)'),
        page.locator('main section:nth-of-type(3)'),
      ],
      maxDiffPixelRatio: 0.1,
    });
  });

  test('events card grid', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/events');
    // NOT networkidle: this file's own guards were rewritten off it because
    // 500ms of zero requests never arrives on pages with maps, lazy images and
    // analytics — these two screenshots were the last callers, and they timed
    // out under --update-snapshots, so their baselines silently stayed on the
    // pre-rebrand design while home/trips regenerated.
    await page.waitForSelector('#root *', { state: 'attached', timeout: 20_000 });
    await dismissCookieBanner(page);
    await page.waitForTimeout(500);
    // Events grid is data-driven (the hourly pipeline rotates cards daily —
    // the 0.02 gate failed every night once content drifted off-baseline).
    // Same rationale as the venues grid below: 35% still catches layout /
    // color regressions.
    await expect(page).toHaveScreenshot('events-desktop.png', {
      maxDiffPixelRatio: 0.35,
    });
  });

  test('venues card grid', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/venues');
    // NOT networkidle: this file's own guards were rewritten off it because
    // 500ms of zero requests never arrives on pages with maps, lazy images and
    // analytics — these two screenshots were the last callers, and they timed
    // out under --update-snapshots, so their baselines silently stayed on the
    // pre-rebrand design while home/trips regenerated.
    await page.waitForSelector('#root *', { state: 'attached', timeout: 20_000 });
    await dismissCookieBanner(page);
    await page.waitForTimeout(500);
    // Venues grid is data-driven (recent listings shuffle hard between
    // requests). 35% tolerance — still catches layout/color regressions.
    await expect(page).toHaveScreenshot('venues-desktop.png', {
      maxDiffPixelRatio: 0.35,
    });
  });
});

// Deterministic surfaces exercise compiled CSS without depending on live inventory.
test.describe('design system: hover motion', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('main');
    await page.evaluate(() => {
      const fixture = document.createElement('div');
      fixture.style.cssText =
        'position:fixed;top:100px;left:40px;z-index:2147483647;padding:24px;background:white';
      fixture.innerHTML =
        '<a href="#" id="motion-card" class="group card-lift block p-6">Card<span id="motion-photo" class="img-lazy-fade loaded block group-hover:scale-[1.025] motion-reduce:scale-100">Photo</span></a>';
      document.body.append(fixture);
    });
  });

  test('hover preserves contrast and smoothly zooms photos, then returns to rest', async ({
    page,
  }) => {
    const card = page.locator('#motion-card');
    const photo = page.locator('#motion-photo');
    await card.hover();
    await expect(card).toHaveCSS('opacity', '1');
    await expect(card).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, -2)');
    await expect(photo).toHaveCSS('scale', '1.025');
    expect(await photo.evaluate((el) => getComputedStyle(el).transitionProperty)).toContain(
      'scale',
    );
    await page.mouse.move(900, 700);
    await expect(card).toHaveCSS('transform', 'none');
    await expect(photo).toHaveCSS('scale', 'none');
  });

  test('keyboard focus lifts cards; reduced motion keeps cards and photos still', async ({
    page,
  }) => {
    const card = page.locator('#motion-card');
    await card.focus();
    await expect(card).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, -2)');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await card.hover();
    await expect(card).toHaveCSS('transform', 'none');
    await expect(page.locator('#motion-photo')).toHaveCSS('scale', '1');
  });
});

test.describe('design system: surface and page motion', () => {
  test('overlays settle without moving their anchor and exit faster', async ({ page }) => {
    await page.goto('/about');
    await page.waitForSelector('main');
    await page.evaluate(() => {
      const surface = document.createElement('div');
      surface.id = 'motion-surface-probe';
      surface.className = 'motion-surface';
      surface.dataset.state = 'open';
      surface.style.cssText =
        'position:fixed;left:50%;top:50%;translate:-50% -50%;width:200px;height:100px;background:white;z-index:2147483647';
      document.body.append(surface);
    });
    const surface = page.locator('#motion-surface-probe');
    await expect(surface).toHaveCSS('animation-name', 'surface-enter');
    await expect(surface).toHaveCSS('animation-duration', '0.2s');
    await expect(surface).toHaveCSS('transform', 'none');
    const bounds = await surface.boundingBox();
    expect(bounds!.x + bounds!.width / 2).toBeCloseTo(page.viewportSize()!.width / 2);
    await surface.evaluate((el) => {
      el.dataset.state = 'closed';
    });
    await expect(surface).toHaveCSS('animation-duration', '0.14s');
    await expect(surface).toHaveCSS('opacity', '0');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await surface.evaluate((el) => {
      el.dataset.state = 'open';
    });
    await expect(surface).toHaveCSS('animation-name', 'none');
    await expect(surface).toHaveCSS('opacity', '1');
    await expect(surface).toHaveCSS('transform', 'none');
  });

  for (const width of [1280, 390]) {
    test(`navigation stays immediate and motion-free when requested at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/about');
      await page.waitForSelector('main');
      await expect(page.locator('.route-fade')).toHaveCount(0);
      await page.locator('header a[href="/"]').first().click();
      await expect(page.locator('.route-fade')).toHaveCount(1);
      await expect(page.locator('.route-fade')).toHaveCSS('transform', 'none');
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goBack();
      await expect(page.locator('main')).toBeVisible();
      await expect(page.locator('.route-fade')).toHaveCSS('animation-name', 'none');
      await expect(page.locator('.route-fade')).toHaveCSS('opacity', '1');
    });
  }
});

test.describe('design system: loading and empty states', () => {
  for (const width of [1280, 390]) {
    test(`venue loading resolves to an actionable empty state at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await neutralizeVisitorGeo(page);
      let releaseRequests: () => void;
      const pending = new Promise<void>((resolve) => {
        releaseRequests = resolve;
      });
      await page.route('**/rest/v1/**', async (route) => {
        await pending;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: { 'content-range': '*/0' },
          body: '[]',
        });
      });
      await page.goto('/venues');
      await dismissCookieBanner(page);
      const loading = page.getByRole('status', { name: 'Loading venues', exact: true });
      await expect(loading).toBeVisible();
      await expect(loading).toHaveAttribute('data-loading-phase', 'loading');
      const shape = loading.locator('[data-slot="skeleton"]').first();
      const bounds = await shape.boundingBox();
      expect(bounds!.width).toBeGreaterThan(width === 1280 ? 200 : 250);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await expect(shape).toHaveCSS('animation-name', 'none');
      releaseRequests!();
      const empty = page.getByRole('region', { name: 'No venues yet', exact: true });
      await expect(empty).toBeVisible();
      await expect(empty.getByRole('button', { name: 'Submit a Venue' })).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
    });
  }
});
