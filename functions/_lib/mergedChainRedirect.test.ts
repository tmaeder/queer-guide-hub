/**
 * A slug merged twice must 301 once, to the live row.
 *
 * The merge cores write `drop_slug -> keep` and leave older redirects that
 * already pointed at `drop` untouched. Before the resolver followed the merge
 * pointer, /venues/hanlan-s-point-beach-3 answered 301 -> hanlan-s-point-beach-2
 * (itself merged) -> 301 -> hanlan-s-point-beach. Measured on prod 2026-12-18:
 * 619 venue and 234 event redirects in that state, 348 of the venue ones
 * created that month.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { resolveSlugRedirect } from './detail';

const env = {
  SUPABASE_URL: 'https://x.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'k',
  SUPABASE_ANON_KEY: 'anon',
} as never;
type Row = Record<string, unknown>;

function mockDb(tables: Record<string, Row[]>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const u = new URL(url);
      const table = u.pathname.split('/').pop() as string;
      let rows = tables[table] ?? [];
      for (const key of ['slug', 'old_slug', 'id', 'status']) {
        const want = u.searchParams.get(key)?.replace(/^eq\./, '');
        if (want) rows = rows.filter((r) => r[key] === want);
      }
      if (u.searchParams.get('duplicate_of_id') === 'is.null')
        rows = rows.filter((r) => r.duplicate_of_id == null);
      return new Response(JSON.stringify(rows), { status: 200 });
    }),
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('merged-twice slugs', () => {
  it('follows duplicate_of_id to the live venue in one 301', async () => {
    mockDb({
      venue_slug_redirects: [{ old_slug: 'beach-3', venue_id: 'mid' }],
      venues: [
        { id: 'mid', slug: 'beach-2', duplicate_of_id: 'live' },
        { id: 'live', slug: 'beach', duplicate_of_id: null },
      ],
    });
    await expect(resolveSlugRedirect(env, '/venues/beach-3')).resolves.toBe('/venues/beach');
  });

  it('reaches a city whose filter refuses merged rows', async () => {
    mockDb({
      city_slug_redirects: [{ old_slug: 'bruessel-2', city_id: 'mid' }],
      cities: [
        { id: 'mid', slug: 'bruessel', duplicate_of_id: 'live' },
        { id: 'live', slug: 'brussels', duplicate_of_id: null },
      ],
    });
    await expect(resolveSlugRedirect(env, '/city/bruessel-2')).resolves.toBe('/city/brussels');
  });

  it('stops on a merge cycle instead of looping', async () => {
    mockDb({
      event_slug_redirects: [{ old_slug: 'x', event_id: 'a' }],
      events: [
        { id: 'a', slug: 'a-slug', duplicate_of_id: 'b' },
        { id: 'b', slug: 'b-slug', duplicate_of_id: 'a' },
      ],
    });
    await expect(resolveSlugRedirect(env, '/events/x')).resolves.toMatch(/^\/events\/[ab]-slug$/);
  });
});
