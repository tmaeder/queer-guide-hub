import { expect, test } from '@playwright/test';
import { authenticated, ADMIN_SESSION_REQUIRED, gotoAdmin } from './support/adminAuth';

test('full link advances while the venue list is still refreshing', async ({ page }) => {
  test.skip(!authenticated, ADMIN_SESSION_REQUIRED);
  const items = ['First fixture', 'Next fixture'].map((name) => ({
    name_key: name,
    venue_name: name,
    city_id: 'fixture',
    city: 'Test',
    events: 2,
    series: 0,
    sources: ['fixture'],
    addresses: 1,
    exact_matches: 1,
  }));
  const members = ['fixture-one', 'fixture-two'].map((event_id) => ({
    event_id,
    title: event_id,
    event_status: 'active',
    source: 'fixture',
    updated_at: '2026-01-01T00:00:00Z',
  }));
  let saved = false;
  const details: string[] = [];
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  // Only exercise the deployed client. Keep every fixture and write inside Playwright.
  await page.route('**/rest/v1/rpc/*admin_review_venue_bundle*', async (route) => {
    const rpc = new URL(route.request().url()).pathname.split('/').pop();
    if (rpc === 'get_admin_review_venue_bundles') {
      if (saved) await pending;
      const rows = saved ? items.slice(1) : items;
      return route.fulfill({
        json: {
          items: rows,
          total: rows.length,
          events_total: rows.length * 2,
          per_page: 25,
          sources: [],
        },
      });
    }
    const body = route.request().postDataJSON();
    if (rpc === 'get_admin_review_venue_bundle') {
      details.push(body.p_name_key);
      return route.fulfill({
        json: {
          venue_name: body.p_name_key,
          members,
          candidates: [
            { id: 'test-id', name: 'Test venue', name_exact: true, possible_duplicates: [] },
          ],
        },
      });
    }
    expect(rpc).toBe('decide_admin_review_venue_bundle');
    expect(body.p_events.map((e: { event_id: string }) => e.event_id)).toEqual(
      members.map((e) => e.event_id),
    );
    saved = true;
    return route.fulfill({
      json: { ok: true, linked: members.map((e) => e.event_id), failed: [], remaining: [] },
    });
  });
  try {
    await gotoAdmin(page, '/admin/review?view=places', 'Review queue');
    await page.getByRole('radio', { name: 'Test venue' }).check();
    await page.getByRole('button', { name: 'Link 2 events to Test venue' }).click();
    await expect(page.getByRole('heading', { name: 'Next fixture' })).toBeVisible();
    await expect.poll(() => details).toEqual(['First fixture', 'Next fixture']);
    expect(saved).toBe(true);
  } finally {
    release();
  }
});
