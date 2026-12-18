/**
 * The crawler venue page prints the same address as the SPA: the structured
 * parts in the country's own order when they exist, else the free text.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { resolveDetailRoute } from './detail';

type Row = Record<string, unknown>;
const ENV = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'anon' } as never;

function mockVenue(row: Row) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const u = new URL(url);
      if (u.pathname.includes('/rpc/')) return new Response('false', { status: 200 });
      const table = u.pathname.split('/').pop();
      const slug = u.searchParams.get('slug')?.replace(/^eq\./, '');
      const rows = table === 'venues' && slug === row.slug ? [row] : [];
      return new Response(JSON.stringify(rows), { status: 200 });
    }),
  );
}

function postalAddress(jsonLd: string): Record<string, string> | undefined {
  const list = [...jsonLd.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].flatMap((m) => {
    const doc = JSON.parse(m[1]) as unknown;
    return Array.isArray(doc) ? doc : [doc];
  });
  const business = list.find((d) => d && typeof d === 'object' && 'address' in d) as
    { address?: Record<string, string> } | undefined;
  return business?.address;
}

afterEach(() => vi.unstubAllGlobals());

describe('venue address on the crawler page', () => {
  it('uses the structured parts in the country layout', async () => {
    mockVenue({
      name: 'Denver Trade',
      slug: 'trade-denver',
      address: '475 santa fe dr',
      street: 'Santa Fe Drive',
      house_number: '475',
      postal_code: '80204',
      city: 'Denver',
      state: 'Colorado',
      country: 'United States',
      countries: { code: 'US' },
      safety_gated: false,
    });
    const r = await resolveDetailRoute(ENV, '/venues/trade-denver');
    expect(r?.body).toContain('475 Santa Fe Drive, Denver, CO 80204, United States');
    expect(postalAddress(r!.jsonLd)?.streetAddress).toBe('475 Santa Fe Drive');
  });

  it('falls back to the free text without structured parts', async () => {
    mockVenue({
      name: 'Bar',
      slug: 'bar-zurich',
      address: 'Konradstrasse 1',
      city: 'Zürich',
      country: 'Switzerland',
      safety_gated: false,
    });
    const r = await resolveDetailRoute(ENV, '/venues/bar-zurich');
    expect(r?.body).toContain('Konradstrasse 1, Zürich, Switzerland');
    expect(postalAddress(r!.jsonLd)?.streetAddress).toBe('Konradstrasse 1');
  });
});
