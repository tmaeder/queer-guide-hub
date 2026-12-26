import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveDetailRoute } from './detail';

const ENV = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'anon' } as never;

function mockVenue(closure_status: string) {
  const row = {
    name: 'T&M',
    slug: 'tandm',
    city: 'Zurich',
    safety_gated: false,
    closure_status,
    closed_at: closure_status === 'open' ? null : '2026-01-01T00:00:00Z',
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const u = new URL(url);
      if (u.pathname.includes('/rpc/')) return new Response('false', { status: 200 });
      const hit = u.pathname.endsWith('/venues') && u.searchParams.get('slug') === 'eq.tandm';
      return new Response(JSON.stringify(hit ? [row] : []), { status: 200 });
    }),
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('closed venues on the crawler page', () => {
  it.each(['permanently_closed', 'renamed'])('serves no page for %s', async (status) => {
    mockVenue(status);
    expect(await resolveDetailRoute(ENV, '/venues/tandm')).toBeNull();
  });

  it.each(['open', 'temporarily_closed'])('still serves %s', async (status) => {
    mockVenue(status);
    expect((await resolveDetailRoute(ENV, '/venues/tandm'))?.body).toContain('T&amp;M');
  });
});
