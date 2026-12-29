import { test, expect, type APIRequestContext } from '@playwright/test';
import { anonHeaders, SUPABASE_REST_URL as URL } from './support/anonKey';

// Read-only production acceptance checks for the reviewed cleanup. The pinned
// examples are deliberate positive controls for alias merging and false positives.
const CANONICAL = 'faa4d308-68b2-4986-95fa-404798c22492';
async function rows(request: APIRequestContext, path: string) {
  const response = await request.get(`${URL}/rest/v1/${path}`, { headers: await anonHeaders(request) });
  expect(response.ok(), `${path}: HTTP ${response.status()}`).toBeTruthy();
  return response.json();
}

test('anonymous production search serves the canonical festival once in global and city feeds', async ({ request }) => {
  for (const location of [{}, { p_city_id: '30d15c18-5b9e-498a-8b76-08cb78b4647f' }]) {
    const response = await request.post(`${URL}/rest/v1/rpc/search_events`, {
      headers: await anonHeaders(request),
      data: { p_search: 'Darklands', p_start: '2027-02-01T00:00:00Z', p_end: '2027-03-01T00:00:00Z', p_limit: 500, ...location },
    });
    expect(response.ok()).toBeTruthy();
    const rows = await response.json();
    expect(rows.length).toBeLessThan(500);
    expect(rows).toContainEqual(expect.objectContaining({
      event: expect.objectContaining({ parent_event_id: CANONICAL }),
    }));
    const result = rows.filter(({ event }: { event: { parent_event_id: string | null; title: string } }) =>
      !event.parent_event_id && /darklands/i.test(event.title),
    );
    expect(result).toHaveLength(1);
    expect(result[0].event).toMatchObject({ id: CANONICAL, title: 'Beyond Darklands', duplicate_of_id: null, parent_event_id: null });
    expect(result[0].event.start_date).toContain('2027-02-16');
    expect(result[0].event.end_date).toContain('2027-02-22');
  }
});

for (const alias of ['darklands-antwerpen-2027', 'darklands-antwerp-fetish-festival', 'darklands-antwerp-after-parties']) {
  test(`production alias /${alias} reaches the canonical festival page`, async ({ page }) => {
    const response = await page.goto(`/events/${alias}`, { waitUntil: 'domcontentloaded' });
    expect(response?.status()).toBeLessThan(400);
    await expect(page).toHaveURL(/\/events\/beyond-darklands(?:\?.*)?$/);
    await expect(page.locator('h1').first()).toContainText('Beyond Darklands', { timeout: 30_000 });
    await expect(page.locator('h1')).toHaveCount(1);
  });
}

test('a reader can search the production list and open the single festival card', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  await page.goto('/events', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /necessary only|nur notwendige|accept all|alle akzeptieren/i }).first().click({ timeout: 5000 }).catch(() => {});
  const search = page.getByRole('textbox', { name: /search events|veranstaltungen suchen/i });
  await expect(search).toBeVisible({ timeout: 30_000 });
  await search.fill('Darklands');
  await search.press('Enter');
  // A fresh visitor is scoped to their IP-derived city. Antwerp's festival is
  // found through the same worldwide control a reader outside Belgium uses.
  const worldwide = page.getByRole('button', { name: /show worldwide|weltweit anzeigen/i });
  if (await worldwide.isVisible()) await worldwide.click();
  await page.locator('a[href*="/festivals?"][href*="Darklands"]').first().click();
  const festival = page.locator('a[href$="/festivals/beyond-darklands"]');
  await expect(festival).toHaveCount(1, { timeout: 30_000 });
  await expect(page.getByRole('heading', { name: 'Darklands Antwerp Fetish Festival', exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Darklands Antwerp After Parties', exact: true })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('production-single-festival-card.png'), fullPage: true });
  await festival.click();
  await expect(page).toHaveURL(/\/(?:events|festivals)\/beyond-darklands(?:\?.*)?$/);
  await expect(page.locator('h1').first()).toContainText('Beyond Darklands');
});

test('different training schedules and venue sales remain separate public records', async ({ request }) => {
  for (const ids of [
    ['9a194fb6-9373-433a-a669-07f552c23311', 'f00674fc-c829-4016-8cd9-f7d0252e6b6a'],
    ['67db3e8f-fcb5-4e00-b7c5-71673d31c7b8', '5233f777-06d4-4388-ac87-cd7511b1f6ff'],
  ]) {
    const result = await rows(request, `events?select=id,duplicate_of_id,slug&id=in.(${ids.join(',')})`);
    expect(result).toHaveLength(2);
    expect(result.every((e: { duplicate_of_id: string | null }) => e.duplicate_of_id === null)).toBe(true);
    expect(new Set(result.map((e: { slug: string }) => e.slug)).size).toBe(2);
  }
});

test('Brighton festival owns its campground and the independent youth camp is not hidden under Nashville Pride', async ({ request }) => {
  const [campground] = await rows(request, 'events?select=id,parent_event_id,duplicate_of_id&id=eq.b336d258-ec8f-4c8e-a66b-02e4e81fa3fb');
  expect(campground).toMatchObject({ parent_event_id: 'e393596a-6d08-48b9-b7c6-fddddc4c7e14', duplicate_of_id: null });
  const [festival] = await rows(request, 'events?select=id,parent_event_id,duplicate_of_id&id=eq.e393596a-6d08-48b9-b7c6-fddddc4c7e14');
  expect(festival).toMatchObject({ parent_event_id: null, duplicate_of_id: null });
  const [camp] = await rows(request, 'events?select=id,parent_event_id,duplicate_of_id&id=eq.07a2c954-548d-49f5-af77-f1021de62b1e');
  expect(camp).toMatchObject({ parent_event_id: null, duplicate_of_id: null });
});

test('anonymous readers cannot call the internal identity matching RPC', async ({ request }) => {
  const response = await request.post(`${URL}/rest/v1/rpc/find_event_identity_candidates`, {
    headers: await anonHeaders(request), data: { p_title: 'Darklands', p_start_date: '2027-02-16T00:00:00Z' },
  });
  expect([401, 403]).toContain(response.status());
});
