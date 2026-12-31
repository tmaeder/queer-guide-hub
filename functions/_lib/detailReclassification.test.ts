import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveSlugRedirect } from './detail';
import type { Env } from './sitemap';

const env = {
  SUPABASE_URL: 'https://project.example',
  SUPABASE_ANON_KEY: 'test',
} as unknown as Env;

afterEach(() => vi.unstubAllGlobals());

describe('venue reclassification redirects', () => {
  it.each([
    ['organizations', 'sample-pride'],
    ['festivals', 'renamed-pride'],
  ])('redirects an archived venue to /%s', async (target_kind, target_slug) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const request = new URL(input);
        if (request.pathname.endsWith('/venue_reclassification_redirects')) {
          expect(request.searchParams.get('old_slug')).toBe('eq.sample-pride');
          return Response.json([{ target_kind, target_slug }]);
        }
        if (request.pathname.endsWith('/organizations') && target_kind === 'organizations') {
          return Response.json([{ slug: target_slug }]);
        }
        return Response.json([]);
      }),
    );
    expect(await resolveSlugRedirect(env, '/venues/sample-pride')).toBe(
      `/${target_kind}/${target_slug}`,
    );
  });

  it('rejects unexpected redirect namespaces', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) =>
        String(input).includes('/venue_reclassification_redirects')
          ? Response.json([{ target_kind: 'https://example.org', target_slug: 'sample' }])
          : Response.json([]),
      ),
    );
    expect(await resolveSlugRedirect(env, '/venues/sample-pride')).toBeNull();
  });
});
