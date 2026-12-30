/**
 * Search-results regression coverage for the bug-sweep PR.
 *
 * The worker is mocked at the network layer so this suite runs against any
 * baseURL (local or prod) without depending on Meili index state. We only
 * assert UI-level invariants from the original bug report:
 *   - no `undefined` string anywhere in the rendered DOM
 *   - filters actually narrow the rendered cards
 *   - pagination shows up + survives reload
 *   - "Keep typing" empty state for sub-2-char queries (no network call)
 *   - long queries don't break layout
 *   - sort dropdown hides Price for venue-only sets
 */
import { test, expect, Route, Request } from '@playwright/test';
import { readFileSync } from 'node:fs';
import {
  localSnapshotRequired,
  localSnapshotSqlEnvironment,
  runLocalSnapshotSql,
} from './support/localSnapshotSql';

import { matchesSearchWorker } from './support/searchWorker';

type Hit = {
  objectID: string;
  title: string;
  type: string;
  category?: string;
};

function mockSearch(
  hitsByPage: Record<number, Hit[]>,
  totalHits = Object.values(hitsByPage).flat().length,
) {
  return async (route: Route, request: Request) => {
    const body = JSON.parse((await request.postData()) || '{}');
    const page = Number(body.page) || 1;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        hits: hitsByPage[page] || [],
        suggestions: [],
        facetDistribution: { type: { venue: totalHits } },
        totalHits,
        page,
        hitsPerPage: 20,
      }),
    });
  };
}

const venuesPage1: Hit[] = Array.from({ length: 20 }, (_, i) => ({
  objectID: `v${i + 1}`,
  title: `Venue ${i + 1}`,
  type: 'venue',
  category: 'Bar',
}));
const venuesPage2: Hit[] = Array.from({ length: 5 }, (_, i) => ({
  objectID: `v${21 + i}`,
  title: `Venue ${21 + i}`,
  type: 'venue',
  category: 'Bar',
}));

test.describe('search results', () => {
  // Search also merges live public event titles (publicEventTitles). These
  // tests mock the worker, so stub the live lookup too or real events shift
  // and outnumber the fixture hits.
  test.beforeEach(async ({ page }) => {
    await page.route('**/rest/v1/rpc/public_event_matches*', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
    );
  });

  test('q=queer renders no blank cards and no literal `undefined`', async ({ page }) => {
    await page.route(matchesSearchWorker, mockSearch({ 1: venuesPage1 }, 20));
    await page.goto('/search?q=queer');
    await expect(page.getByText('Venue 1', { exact: true })).toBeVisible();
    expect(await page.locator('text=undefined').count()).toBe(0);
  });

  test('q=berlin&categories=Bar shows only Bar venues — no city/personality facet bucket', async ({
    page,
  }) => {
    const mixed: Hit[] = [
      { objectID: 'v1', title: 'Bar Berlin', type: 'venue', category: 'Bar' },
      { objectID: 'c1', title: 'Berlin', type: 'city', category: undefined },
      { objectID: 'p1', title: 'Berlin Person', type: 'personality', category: undefined },
    ];
    await page.route(matchesSearchWorker, mockSearch({ 1: mixed }, 3));
    await page.goto('/search?q=berlin&categories=Bar');
    await expect(page.getByText('Bar Berlin')).toBeVisible();
    // city/personality must be filtered out by the post-filter.
    await expect(page.getByText('Berlin Person')).toHaveCount(0);
  });

  test('Load more appends page 2 results in-place', async ({ page }) => {
    await page.route(matchesSearchWorker, mockSearch({ 1: venuesPage1, 2: venuesPage2 }, 25));
    await page.goto('/search?q=berlin');
    await expect(page.getByRole('heading', { name: 'Venue 1', exact: true })).toBeVisible();
    // Scroll to bottom — the IntersectionObserver inside LoadMore auto-fires.
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(page.getByRole('heading', { name: 'Venue 21', exact: true })).toBeVisible({
      timeout: 10_000,
    });
    // Page 1 results remain — infinite-scroll, not pagination.
    await expect(page.getByRole('heading', { name: 'Venue 1', exact: true })).toHaveCount(1);
  });

  test('q=a shows Keep typing empty state and never hits the worker', async ({ page }) => {
    let calls = 0;
    await page.route(matchesSearchWorker, async (route) => {
      calls += 1;
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{"hits":[]}' });
    });
    await page.goto('/search?q=a');
    await expect(page.getByText(/keep typing/i)).toBeVisible();
    expect(calls).toBe(0);
  });

  test('200-character query does not break the heading layout', async ({ page }) => {
    const longQ = 'q'.repeat(200);
    await page.route(matchesSearchWorker, mockSearch({ 1: [] }, 0));
    await page.goto(`/search?q=${longQ}`);
    const heading = page.locator('h1');
    const headingBox = await heading.boundingBox();
    const viewport = page.viewportSize();
    if (headingBox && viewport) {
      expect(headingBox.width).toBeLessThanOrEqual(viewport.width);
    }
  });

  test('venue-only result set hides Price sort options', async ({ page }) => {
    await page.route(matchesSearchWorker, mockSearch({ 1: venuesPage1 }, 20));
    await page.goto('/search?q=berlin&types=venue');
    // Wait for the result-page controls bar to mount. The sort control is a
    // Radix Select <button role=combobox> whose SelectValue shows the current
    // sort ("Relevance"). Target it directly rather than a copy-coupled label.
    const sortTrigger = page
      .getByRole('combobox')
      .filter({ hasText: /relevance/i })
      .first();
    await expect(sortTrigger).toBeVisible();
    await sortTrigger.click();
    // Options render into a Radix portal; assert the Price option is absent.
    await expect(page.getByRole('option', { name: /price: low to high/i })).toHaveCount(0);
  });
});

// The critical-path workflow restores and migrates a native loopback database.
// Fail closed when local CI lacks its database; intentional external browser
// smoke runs without a database do not run the transactional SQL fixture.
test('native directory decisions gate search before pagination and facets', () => {
  const dbUrl = process.env.E2E_TAXONOMY_DB_URL;
  if (!dbUrl && localSnapshotRequired()) {
    throw new Error('Local snapshot search regression requires its loopback database URL');
  }
  test.skip(!dbUrl, 'Requires the isolated native snapshot database');
  const sql = readFileSync(
    new URL('../supabase/tests/directory_search_visibility.sql', import.meta.url),
    'utf8',
  );
  // ON_ERROR_STOP closes/rolls back failed transactions; the fixture explicitly
  // rolls back successful ones. Endpoints are validated before psql is spawned.
  expect(runLocalSnapshotSql(sql)).toContain('directory search native snapshot regression passed');
});

// Native regression guard is also exercised without a database or credentials.
test('native snapshot SQL refuses remote and ambiguous connection environments', () => {
  const local = {
    QG_CI_LOCAL_ONLY: '1',
    QG_CI_LOCAL_DB_PORT: '54322',
    E2E_BASE_URL: 'http://127.0.0.1:4174',
    VITE_SUPABASE_URL: 'http://127.0.0.1:54321',
    E2E_TAXONOMY_DB_URL: 'postgresql://local:synthetic@127.0.0.1:54322/postgres',
    VITE_SUPABASE_ANON_KEY: 'synthetic',
    E2E_ADMIN_EMAIL: 'ci-admin@example.test',
    E2E_ADMIN_PASSWORD: 'synthetic',
    PGHOST: 'remote.invalid',
    PGOPTIONS: '-c search_path=unsafe',
    PGSERVICE: 'unsafe',
  };
  expect(localSnapshotRequired(local)).toBe(true);
  const pg = localSnapshotSqlEnvironment(local);
  expect(pg.PGHOSTADDR).toBe('127.0.0.1');
  expect(pg.PGDATABASE).toBe('postgres');
  expect(pg.PGOPTIONS).toBeUndefined();
  expect(pg.PGSERVICE).toBeUndefined();
  for (const change of [
    { E2E_BASE_URL: 'https://remote.invalid' },
    { VITE_SUPABASE_URL: 'https://remote.invalid' },
    { E2E_TAXONOMY_DB_URL: '' },
    { E2E_TAXONOMY_DB_URL: 'postgresql://local:synthetic@remote.invalid:54322/postgres' },
    { E2E_TAXONOMY_DB_URL: local.E2E_TAXONOMY_DB_URL + '?host=remote.invalid' },
    { E2E_TAXONOMY_DB_URL: local.E2E_TAXONOMY_DB_URL.replace('/postgres', '/host%3Dremote.invalid') },
    { QG_CI_LOCAL_DB_PORT: '54323' },
  ]) {
    expect(() => localSnapshotSqlEnvironment({ ...local, ...change })).toThrow();
  }
});
