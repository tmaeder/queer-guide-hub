import { test, expect, type APIRequestContext } from '@playwright/test';

// A merged venue's old URL reaches the live page in ONE 301.
//
// Merge cores write `drop_slug -> keep` and leave older redirects that pointed at
// `drop` where they were, so a slug merged twice used to answer 301 -> a retired
// slug -> 301 again (measured 2026-12-18: 619 venue and 234 event redirects;
// /venues/hanlan-s-point-beach-3 -> -2 -> hanlan-s-point-beach). The edge resolver
// now follows duplicate_of_id to the live row.
//
// The second group are the venues merged on 2026-12-19 by the shared Google
// place-id candidate key (99991797628124), e.g. "My Bar Roma" into "My Bar".
//
// Each case asserts the invariant, not a fixed target: one 301, and the target
// answers 200 itself. If a survivor is later merged again the assertion still
// holds, because the resolver must follow that merge too.

const UA = { 'user-agent': 'Googlebot/2.1 (+http://www.google.com/bot.html)' };

const CHAINED = [
  'hanlan-s-point-beach-3',
  'boyberry-barcelona-1',
  'limelight-hotel-aspen-location-664535af-e2d0-4eaf-9ff4-d8ece4f7f54d',
];

const PLACE_ID_MERGED = [
  'my-bar-roma',
  'coming-out-roma',
  'cud',
  'never-mind-night-club',
  'the-two-brewers-clapham',
  'woofx',
];

async function hop(request: APIRequestContext, path: string) {
  const res = await request.get(path, { headers: UA, maxRedirects: 0 });
  return { status: res.status(), location: res.headers()['location'] ?? '' };
}

test('a nonsense venue slug is a 404, so a 301 below is a real redirect', async ({ request }) => {
  const r = await hop(request, `/venues/zz-no-such-venue-${Date.now()}`);
  expect(r.status).toBe(404);
});

for (const slug of [...CHAINED, ...PLACE_ID_MERGED]) {
  test(`/venues/${slug} reaches a live page in one 301`, async ({ request }) => {
    const first = await hop(request, `/venues/${slug}`);
    expect(first.status, `first hop for ${slug}`).toBe(301);
    const target = new URL(first.location, 'https://queer.guide');
    expect(target.pathname).toMatch(/^\/venues\/[^/]+$/);
    expect(target.pathname).not.toBe(`/venues/${slug}`);

    const second = await hop(request, target.pathname);
    expect(second.status, `${target.pathname} must be the live page, not another redirect`).toBe(
      200,
    );
  });
}
