/**
 * The tag page's linked-content lookup must sort by entity_id.
 *
 * Sorted by fetchRows' default `id`, Postgres walked the primary key and
 * filtered: for `drag` (10 venues among 545k assignments) the venue lookup took
 * 23 s, hit PostgREST's 8 s statement timeout, and held every /tags/drag
 * document for 8 s, which failed the deploy smoke test.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveDetailRoute } from './detail';

const ENV = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'anon' } as never;

afterEach(() => vi.unstubAllGlobals());

describe('tag linked content', () => {
  it('asks for tag assignments in entity_id order, served by the tag index', async () => {
    const urls: URL[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const u = new URL(url);
        urls.push(u);
        if (u.pathname.includes('/rpc/')) return new Response('null', { status: 200 });
        const table = u.pathname.split('/').pop();
        const rows =
          table === 'unified_tags'
            ? [{ id: 't1', name: 'Drag', slug: 'drag', description: 'Drag performance.' }]
            : [];
        return new Response(JSON.stringify(rows), { status: 200 });
      }),
    );

    await resolveDetailRoute(ENV, '/tags/drag');

    const lookups = urls.filter((u) => u.pathname.endsWith('/unified_tag_assignments'));
    expect(lookups.map((u) => u.searchParams.get('entity_type')).sort()).toEqual([
      'eq.event',
      'eq.news',
      'eq.venues',
    ]);
    for (const u of lookups) {
      expect(u.searchParams.get('tag_id')).toBe('eq.t1');
      expect(u.searchParams.get('order')).toBe('entity_id.asc');
      expect(u.searchParams.getAll('id')).toEqual([]);
    }
  });
});
