/** The edge and the app must publish the same metadata for one organisation. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildOrgMeta } from '../OrganizationDetail.meta';
import { withSiteNameMax } from '@/lib/siteTitle';
import { resolveDetailRoute } from '../../../functions/_lib/detail';
import { homepageJsonLd, markEdgeJsonLd } from '../../../functions/_lib/jsonLd';

const ENV = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'anon' } as never;
const ORG = {
  id: 'o1',
  slug: 'acme-support',
  name: 'Acme Support',
  status: 'active',
  roles: ['support'],
  description: `<p>Counselling &amp; testing.</p> ${'Open to everyone in the region. '.repeat(8)}`,
  logo_url: 'https://img.queer.guide/logos/acme.png',
  website: 'https://acme.example/',
  social: { instagram: 'https://www.instagram.com/acme' },
};

afterEach(() => vi.unstubAllGlobals());

async function edge(path: string, row: Record<string, unknown> = ORG) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const table = new URL(url).pathname.split('/').pop();
      return new Response(JSON.stringify(table === 'organizations' ? [row] : []), { status: 200 });
    }),
  );
  const r = await resolveDetailRoute(ENV, path);
  const json = new DOMParser()
    .parseFromString(r?.jsonLd ?? '', 'text/html')
    .querySelector('script')?.textContent;
  return { meta: r?.meta, jsonLd: json ? JSON.parse(json) : null };
}

describe('organisation metadata', () => {
  it.each(['/organizations/acme-support', '/spots/acme-support'])(
    'is the same at the edge and in the app (%s)',
    async (path) => {
      const app = buildOrgMeta(ORG as never);
      const e = await edge(path);
      expect(e.meta?.title).toBe('Acme Support | Queer Guide');
      expect(e.meta?.title).toBe(app.title);
      expect(e.meta?.description).toBe(app.description);
      expect(e.meta?.ogImage).toBe(app.ogImage);
      expect(e.jsonLd).toEqual(app.jsonLd);
    },
  );

  it('names the page as url and the own website under sameAs', () => {
    expect(buildOrgMeta(ORG as never).jsonLd).toMatchObject({
      url: 'https://queer.guide/organizations/acme-support',
      sameAs: ['https://acme.example/', 'https://instagram.com/acme'],
    });
  });

  it('publishes no markup in the description', () => {
    const { description } = buildOrgMeta(ORG as never);
    expect(description).toMatch(/^Counselling & testing\. Open/);
    expect(description!.length).toBeLessThanOrEqual(155);
  });

  it('adds address and founding date where the row carries them', async () => {
    const e = await edge('/organizations/acme-support', {
      ...ORG,
      address: 'Main St 1',
      founded_at: '1987-03-12T00:00:00Z',
    });
    expect(e.jsonLd.address.streetAddress).toBe('Main St 1');
    expect(e.jsonLd.foundingDate).toBe('1987-03-12');
  });

  it('keeps the brand when a long name is shortened', () => {
    const title = withSiteNameMax('A'.repeat(90), 60);
    expect(title).toHaveLength(60);
    expect(title.endsWith('… | Queer Guide')).toBe(true);
  });

  it("marks the homepage's Organization block with its path", () => {
    expect(markEdgeJsonLd(homepageJsonLd(), '/').match(/data-qg-edge="\/"/g)).toHaveLength(2);
  });
});
