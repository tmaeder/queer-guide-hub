import { test, expect, type APIRequestContext } from '@playwright/test';
import { anonHeaders } from './support/anonKey';

// The CMS switch "Public" has to hide an event from visitors. Until 2026-12-27
// it only wrote a column: anonymous visitors could read 586 non-public events.
// Reads as the anonymous role, which is what a signed-out browser uses.

const SUPABASE_URL = process.env.VITE_SUPABASE_URL ?? 'https://xqeacpakadqfxjxjcewc.supabase.co';

async function rest(request: APIRequestContext, path: string): Promise<unknown[]> {
  const res = await request.get(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: await anonHeaders(request),
  });
  expect(res.ok(), `${path} -> HTTP ${res.status()}`).toBeTruthy();
  return res.json();
}

test('visitors can read public events and no other', async ({ request }) => {
  // Control: an empty answer below must not come from a table nobody can read.
  expect(await rest(request, 'events?select=id&is_public=eq.true&limit=1')).toHaveLength(1);
  expect(await rest(request, 'events?select=id,title&is_public=eq.false&limit=5')).toEqual([]);
});

test('safety-gated events stay hidden from visitors', async ({ request }) => {
  expect(await rest(request, 'events?select=id&safety_gated=eq.true&limit=5')).toEqual([]);
});
