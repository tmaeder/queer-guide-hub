import { readFileSync } from 'node:fs';
import { test, expect, type APIRequestContext } from '@playwright/test';
import { anonHeaders } from './support/anonKey';
import { gotoAdmin, authenticated, ADMIN_SESSION_REQUIRED } from './support/adminAuth';
const pairs: { kind: string; keepId: string; dropId: string; requiresSignIn?: boolean }[] =
  JSON.parse(readFileSync(new URL('./support/reviewedDedupPairs.json', import.meta.url), 'utf8'));

test.use({ trace: 'off' });

const api = process.env.VITE_SUPABASE_URL ?? 'https://xqeacpakadqfxjxjcewc.supabase.co';
type Entity = {
  id: string;
  slug: string;
  name?: string;
  title?: string;
  duplicate_of_id: string | null;
  [key: string]: unknown;
};
async function headers(request: APIRequestContext, admin = false) {
  const result = await anonHeaders(request);
  if (!admin) return result;
  const storage = process.env.E2E_STORAGE_STATE ?? 'playwright/.auth/admin.json';
  const state = JSON.parse(readFileSync(storage, 'utf8'));
  const origin = state.origins.find(
    (entry: { origin: string }) => entry.origin === 'https://queer.guide',
  );
  const session = JSON.parse(
    origin.localStorage.find((entry: { name: string }) => entry.name.endsWith('-auth-token')).value,
  );
  return { ...result, Authorization: `Bearer ${session.access_token}` };
}
async function rows<T>(request: APIRequestContext, path: string, admin = false): Promise<T[]> {
  const response = await request.get(`${api}/rest/v1/${path}`, {
    headers: await headers(request, admin),
  });
  expect(response.ok(), `${path}: HTTP ${response.status()}`).toBe(true);
  return response.json();
}
async function canonical(request: APIRequestContext, table: string, id: string, admin = false) {
  const seen = new Set<string>();
  for (let hop = 0; hop < 12; hop++) {
    expect(seen.has(id), 'Canonical identity cycle').toBe(false);
    seen.add(id);
    const [entity] = await rows<Entity>(request, `${table}?select=*&id=eq.${id}`, admin);
    expect(entity, `Missing publicly visible ${table} ${id}`).toBeTruthy();
    if (!entity.duplicate_of_id) return entity;
    id = entity.duplicate_of_id;
  }
  throw new Error('Canonical identity exceeded 12 hops');
}

for (const pair of pairs) {
  test(`reviewed ${pair.kind} ${pair.dropId} reaches canonical detail`, async ({
    page,
    request,
  }) => {
    // Public reader control: do not let an admin session mask public RLS failures.
    if (pair.requiresSignIn) {
      test.skip(!authenticated, ADMIN_SESSION_REQUIRED);
      expect(await rows(request, `venues?select=id&id=eq.${pair.keepId}`)).toHaveLength(0);
    } else {
      await page.context().clearCookies();
      await page.addInitScript(() => localStorage.clear());
    }
    const table = pair.kind === 'event' ? 'events' : 'venues';
    const [drop] = await rows<Entity>(
      request,
      `${table}?select=id,slug,duplicate_of_id&id=eq.${pair.dropId}`,
    );
    expect(drop?.duplicate_of_id).toBeTruthy();
    const survivor = await canonical(request, table, pair.keepId, pair.requiresSignIn);
    const response = await page.goto(`/${table}/${drop.slug}`, { waitUntil: 'domcontentloaded' });
    expect(response?.status()).toBeLessThan(400);
    await page.waitForURL((url) => url.pathname === `/${table}/${survivor.slug}`, {
      timeout: 25000,
    });
    await expect(page.locator('h1').first()).toContainText(
      String(survivor.title ?? survivor.name).slice(0, 40),
      { timeout: 25000 },
    );
  });
}

test('verified cafe branches remain separate canonical venues', async ({ request }) => {
  const ids = ['46e4c410-ccab-40fc-a6d1-1a15d94722b4', '0c9331cb-3c24-4b34-91fb-1d3118c02793'];
  const venues = await rows<Entity>(
    request,
    `venues?select=id,address,duplicate_of_id&id=in.(${ids.join(',')})`,
  );
  expect(venues).toHaveLength(2);
  expect(venues.every((venue) => venue.duplicate_of_id === null)).toBe(true);
  expect(new Set(venues.map((venue) => venue.address)).size).toBe(2);
});

test('official screening retains correct room and programme parent', async ({ request }) => {
  const event = await canonical(request, 'events', '68141f51-6357-5e56-ab1b-141e0c094b16');
  expect(event.venue_name).toContain('Langlois');
  expect(event.parent_event_id).toBe('2699f4b5-5f12-529f-8ea1-3011da1379cb');
});

test.describe('authenticated prevention boundary', () => {
  test.skip(!authenticated, ADMIN_SESSION_REQUIRED);

  test('authenticated contact normalization is callable', async ({ request }) => {
    const response = await request.post(`${api}/rest/v1/rpc/canonicalize_contact_email`, {
      headers: await headers(request, true),
      data: { p_raw: 'mailto:info@example.org' },
    });
    expect(response.status()).toBe(200);
    expect(await response.json()).toBe('info@example.org');
  });

  test('admin review workspace loads real decision data', async ({ page, request }) => {
    const decisions = await rows<{ decision_kind: string }>(
      request,
      'dedup_review_queue?select=decision_kind&decision_kind=eq.human_distinct&limit=1',
      true,
    );
    expect(decisions).toHaveLength(1);
    await gotoAdmin(page, '/admin/review', 'Review queue');
    await expect(page.getByRole('navigation', { name: 'Review views' })).toBeVisible();
  });

  for (const kind of ['venue', 'event'] as const) {
    test(`${kind} scheduled cleanup is visible in admin`, async ({ page, request }) => {
      const slug = `dedup_${kind}_batch`;
      const [automation] = await rows<{ name: string; enabled: boolean; last_run_status: string }>(
        request,
        `admin_automations?select=name,enabled,last_run_status&slug=eq.${slug}`,
        true,
      );
      expect(automation?.enabled).toBe(true);
      expect(automation.last_run_status).toBe('success');
      await page.goto(`/admin/automation/list?automation=${slug}`);
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible({ timeout: 25000 });
      await expect(dialog).toContainText(automation.name);
    });

    test(`${kind} duplicate POST is rejected by identity guard`, async ({ request }) => {
      test.skip(
        !process.env.E2E_FIXTURE_IDS,
        'Requires disposable-user runner with guaranteed fixture cleanup',
      );
      // Mutation probes require runner-owned IDs with guaranteed cleanup.
      const ids: string[] = JSON.parse(process.env.E2E_FIXTURE_IDS ?? '[]');
      expect(ids).toHaveLength(2);
      const table = kind === 'venue' ? 'venues' : 'events';
      const seedId =
        kind === 'venue'
          ? '07083304-d886-4de2-ade1-fe18c533ede9'
          : '68141f51-6357-5e56-ab1b-141e0c094b16';
      const seed = await canonical(request, table, seedId);
      const fields =
        kind === 'venue'
          ? ['name', 'address', 'city', 'city_id', 'country', 'country_id', 'category', 'phone']
          : [
              'title',
              'start_date',
              'end_date',
              'city',
              'city_id',
              'country',
              'country_id',
              'venue_id',
              'venue_name',
              'event_type',
              'parent_event_id',
              'date_status',
            ];
      const data = Object.fromEntries(fields.map((field) => [field, seed[field]]));
      Object.assign(data, {
        id: ids[kind === 'venue' ? 0 : 1],
        data_source: 'duplicate-e2e-probe',
        external_id: ids[kind === 'venue' ? 0 : 1],
        review_status: 'unreviewed',
      });
      const response = await request.post(`${api}/rest/v1/${table}`, {
        headers: await headers(request, true),
        data,
      });
      const error = await response.json();
      expect(response.status(), JSON.stringify(error)).toBe(409);
      expect(error.code).toBe('23505');
      expect(error.message).toMatch(
        /Matching content already exists|Multiple identity candidates require review/,
      );
      expect(error.details).toContain(seed.id);
      expect(await rows(request, `${table}?select=id&id=eq.${data.id}`, true)).toHaveLength(0);
    });

    test(`${kind} cleanup supports authenticated bounded dry run`, async ({ request }) => {
      const response = await request.post(`${api}/rest/v1/rpc/run_content_dedup_batch`, {
        headers: await headers(request, true),
        data: { p_type: kind, p_batch_size: 20, p_merge_cap: 0, p_dry_run: true },
      });
      expect(response.ok(), `Dry run HTTP ${response.status()}`).toBe(true);
      const result = await response.json();
      expect(result.dry_run).toBe(true);
      expect(result.scope).toBe('bounded_batch');
      expect(result.records_scanned).toBeGreaterThan(0);
      expect(result.records_scanned).toBeLessThanOrEqual(20);
      expect(result.auto_merged).toBe(0);
    });
  }

  test('anonymous caller cannot run cleanup', async ({ request }) => {
    const response = await request.post(`${api}/rest/v1/rpc/run_content_dedup_batch`, {
      headers: await headers(request),
      data: { p_type: 'event', p_batch_size: 1, p_merge_cap: 0, p_dry_run: true },
    });
    expect([401, 403]).toContain(response.status());
  });
});
