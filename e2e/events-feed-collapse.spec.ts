import { test, expect, type APIRequestContext } from '@playwright/test';
import { anonHeaders } from './support/anonKey';

/**
 * The events browse feed shows each real-world thing ONCE — end to end, on prod.
 *
 * Three defects converged on this feed and all three are asserted here:
 *
 *  1. `search_events` never excluded `duplicate_of_id`, so 598 upcoming events that
 *     had already been merged into another row were still being served. The sibling
 *     PostgREST path in useEvents.tsx had always excluded them, so which one a
 *     reader got depended on whether a city filter was active — the dedup engine's
 *     entire output was invisible on the city feed.
 *  2. 70.9% of the feed was repeat dates of 289 recurring series (a Zürich library's
 *     opening hours appeared 112 times). They are NOT duplicates — each date carries
 *     its own description and ticket URL — so they are grouped, never merged.
 *  3. A festival published one card per day: "lila Queer Festival" beside
 *     "lila. 26 - queer festival: Donnerstag / Freitag / Samstag".
 *
 * EVERY assertion here carries a positive control, because each of these checks
 * passes trivially on an empty result. "No duplicates served" is also true of a
 * feed that returns nothing, and "nothing collapsed" is also true of a corpus where
 * the recompute never ran. So the spec first proves the feed is populated and that
 * collapsing is actually happening, then proves what must be absent.
 *
 * Reads through the ANON PostgREST role — the same role the browser uses — so it
 * asserts what a reader is served, not what a privileged query can see.
 */

const SUPABASE_URL = process.env.VITE_SUPABASE_URL ?? 'https://xqeacpakadqfxjxjcewc.supabase.co';

type EventRow = {
  id: string;
  title: string;
  slug: string;
  duplicate_of_id: string | null;
  parent_event_id: string | null;
  series_next: boolean | null;
  series_size: number | null;
};

async function searchEvents(
  request: APIRequestContext,
  body: Record<string, unknown>,
): Promise<{ total: number; rows: EventRow[] }> {
  const res = await request.post(`${SUPABASE_URL}/rest/v1/rpc/search_events`, {
    headers: { ...(await anonHeaders(request)), 'Content-Type': 'application/json' },
    data: body,
  });
  expect(res.ok(), `search_events -> HTTP ${res.status()}: ${await res.text()}`).toBeTruthy();
  const json = (await res.json()) as Array<{ total: number | string; event: EventRow }>;
  return {
    total: json.length > 0 ? Number(json[0].total) : 0,
    rows: json.map((r) => r.event),
  };
}

/**
 * A plain anon PostgREST read of `events`, for seeding an assertion from live
 * data instead of pinning a title. Same role as everything else here, so it
 * cannot see rows a reader could not.
 */
async function restEvents(
  request: APIRequestContext,
  path: string,
): Promise<Array<{ title: string; series_size: number | null }>> {
  const res = await request.get(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: await anonHeaders(request),
  });
  expect(res.ok(), `${path} -> HTTP ${res.status()}`).toBeTruthy();
  return res.json();
}

test('the browse feed serves no merged duplicate, no series repeat and no programme child', async ({
  request,
}) => {
  const { total, rows } = await searchEvents(request, { p_limit: 1000 });

  // Positive control: every assertion below is vacuously true on an empty feed.
  expect(total, 'browse feed is empty — nothing below proves anything').toBeGreaterThan(100);
  expect(rows.length).toBeGreaterThan(50);

  // SECOND POSITIVE CONTROL, and this one is about the SHAPE rather than the size.
  //
  // Each filter below reads `r.field !== null` or `r.field === false`. On a payload
  // that stopped carrying the field those read `undefined`, which satisfies NEITHER
  // predicate — so all three would report an empty violation set and pass while
  // checking nothing. The size control above does not cover it: a feed of 3,000 rows
  // none of which carries `series_next` is large and proves as little as an empty one.
  //
  // It is reachable rather than theoretical because of how the payload is built:
  // `search_events` composes its jsonb from `to_jsonb(p)` over the whole row rather
  // than naming columns, so a renamed or dropped column silently takes the key with
  // it and `pg_get_functiondef` never mentions the field at all. Assert the keys are
  // PRESENT before trusting their values.
  for (const field of ['duplicate_of_id', 'parent_event_id', 'series_next'] as const) {
    expect(
      rows.some((r) => field in r),
      `search_events payload no longer carries "${field}" — the filter below it passes vacuously`,
    ).toBeTruthy();
  }

  const merged = rows.filter((r) => r.duplicate_of_id !== null);
  expect(
    merged.map((r) => r.slug),
    'merged duplicates are being served again (search_events lost its duplicate_of_id filter)',
  ).toEqual([]);

  const children = rows.filter((r) => r.parent_event_id !== null);
  expect(
    children.map((r) => r.slug),
    'programme children are being served as their own cards again',
  ).toEqual([]);

  const repeats = rows.filter((r) => r.series_next === false);
  expect(
    repeats.map((r) => r.slug),
    'non-representative series occurrences are back in the browse feed',
  ).toEqual([]);
});

test('collapsing is actually happening, and releases when dates are requested', async ({
  request,
}) => {
  // Ranking can put 200 one-off festivals ahead of every recurring series.
  // Derive a real upcoming subject instead of assuming the first page contains one.
  const subjectResponse = await request.get(
    `${SUPABASE_URL}/rest/v1/events?select=id,title,city,city_id,series_key` +
      '&series_size=gt.1&series_next=is.true&duplicate_of_id=is.null&parent_event_id=is.null&status=eq.active' +
      `&or=(end_date.gte.${new Date().toISOString()},and(end_date.is.null,start_date.gte.${new Date().toISOString()}))&limit=1`,
    { headers: { apikey: ANON_KEY!, Authorization: `Bearer ${ANON_KEY!}` } },
  );
  expect(subjectResponse.ok()).toBeTruthy();
  const [subject] = await subjectResponse.json() as Array<{
    id: string; title: string; city: string | null; city_id: string | null; series_key: string;
  }>;
  expect(subject, 'no upcoming recurring series exists — the recompute may be inert').toBeTruthy();
  const scope = { p_search: subject.title, ...(subject.city_id ? { p_city_id: subject.city_id } : { p_city: subject.city }) };
  const browse = await searchEvents(request, { ...scope, p_limit: 200 });

  // POSITIVE CONTROL FOR THE COLLAPSE, asked where it is observable.
  //
  // This took the first 200 rows of the browse feed and required one of them to
  // represent a series. Measured on prod 2026-10-17, that is a SAMPLING problem
  // and not an inert engine: 7 distinct series exist across 46 events (sizes
  // 6-21), `search_events` emits `series_size` correctly for any row it does
  // return — "TINA+ Schwimmen" comes back as 21 — and NONE of the seven
  // representatives falls within the first 1000 rows of the unfiltered feed,
  // which spans 2021-2027 and is not date-ordered. So the old assertion reported
  // "the recompute is inert" about an engine that is working, every nightly.
  //
  // Derived from live data with no pinned title, and it asserts BOTH halves of
  // the claim rather than hoping one lands in a page-1 sample:
  //   1. the column is populated, so the recompute ran;
  //   2. the RPC serves that count, so the collapse reaches a reader.
  //
  // Scoped to non-duplicate upcoming rows because that is the set the browse RPC
  // can return. Anon can read series rows the feed excludes — there is a
  // 93-strong series carrying `duplicate_of_id` — so an unscoped seed would pick
  // a row `search_events` is right to withhold and fail for the wrong reason.
  const seeds = await restEvents(
    request,
    `events?select=title,series_size&series_size=gt.1&duplicate_of_id=is.null` +
      `&start_date=gte.${new Date().toISOString()}&order=series_size.desc&limit=1`,
  );
  expect(
    seeds.length,
    'no event anywhere carries series_size > 1 — the recompute is inert or the column is unpopulated',
  ).toBeGreaterThan(0);

  const served = await searchEvents(request, { p_search: seeds[0].title, p_limit: 10 });
  expect(
    served.rows.filter((r) => (r.series_size ?? 0) > 1).length,
    `the corpus groups "${seeds[0].title}" into ${seeds[0].series_size} dates, but search_events served no row carrying that count — the collapse is not reaching a reader`,
  ).toBeGreaterThan(0);

  // A reader who asks for a date window wants the individual occurrences, so the
  // collapse must release. Derived from the responses, never a hardcoded number:
  // a pinned figure goes stale the moment the corpus changes.
  const now = new Date();
  const in400d = new Date(now.getTime() + 400 * 24 * 3600 * 1000);
  const ranged = await searchEvents(request, {
    ...scope,
    p_start: now.toISOString(),
    p_end: in400d.toISOString(),
    p_limit: 1,
  });

  expect(
    ranged.total,
    'the date-ranged feed is not larger than the collapsed one — the collapse is inert, or it is leaking into the ranged path and hiding dates the reader asked for',
  ).toBeGreaterThan(browse.total);
});

test('grouping costs the reader no page — every day-part URL still resolves', async ({
  request,
  page,
}) => {
  // DERIVED, never a named festival. This test used to search for "lila" and assert
  // it was in the feed; lila ended on 13 September and the assertion started failing
  // that morning — correctly, since an ended festival SHOULD leave the upcoming feed.
  // The product was right and the test was wrong, which is the whole hazard of
  // pinning a spec to one row's dates.
  //
  // The feed half is not restated here either: the test above already asserts no
  // programme child appears, as a property over the whole feed rather than one
  // example.
  //
  // What is unique to this test, and time-independent, is that grouping is not
  // merging: nothing was deleted, so every original URL has to keep working —
  // including an umbrella whose dates have passed.
  const res = await request.get(
    `${SUPABASE_URL}/rest/v1/events` +
      `?select=slug,title,parent_event_id` +
      `&parent_event_id=not.is.null&duplicate_of_id=is.null&status=neq.cancelled` +
      `&safety_gated=is.false&limit=6`,
    { headers: await anonHeaders(request) },
  );
  expect(res.ok(), `events REST -> HTTP ${res.status()}`).toBeTruthy();
  const children = (await res.json()) as Array<{
    slug: string;
    title: string;
    parent_event_id: string;
  }>;

  // Positive control: "every URL resolves" is trivially true of an empty list, and
  // this corpus has had programme children since the linker first ran.
  expect(
    children.length,
    'no programme children exist at all — nothing was checked',
  ).toBeGreaterThan(0);

  const parentIds = [...new Set(children.map((c) => c.parent_event_id))];
  const parentsRes = await request.get(
    `${SUPABASE_URL}/rest/v1/events?select=slug&id=in.(${parentIds.join(',')})`,
    { headers: await anonHeaders(request) },
  );
  const parents = (await parentsRes.json()) as Array<{ slug: string }>;

  for (const slug of [...parents.map((p) => p.slug), ...children.map((c) => c.slug)]) {
    const pageRes = await page.request.get(`/events/${slug}`);
    expect(pageRes.status(), `/events/${slug} should still resolve`).toBe(200);
  }
});
