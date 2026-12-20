import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveDetailRoute } from './detail';
import { buildHubLinksHtml } from './hubLinks';
import { isIndexable, resolveMeta } from './routeMeta';
import { buildBodyHtml } from './routeBody';
import { MARKETPLACE_DEPARTMENT_META, PUBLIC_CONTENT_LINKS } from '../../src/lib/seoMeta';
import { boundArticleBody, cleanContent } from '../../src/utils/htmlDecode';

const { fetchRows, getGlossaryVocabulary } = vi.hoisted(() => ({
  fetchRows: vi.fn(),
  getGlossaryVocabulary: vi.fn(async () => []),
}));
vi.mock('./sitemap', () => ({ fetchRows }));
vi.mock('./glossaryVocabulary', () => ({ getGlossaryVocabulary }));
const env = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'anon' } as never;
afterEach(() => {
  vi.clearAllMocks();
  getGlossaryVocabulary.mockResolvedValue([]);
});

describe('next SEO discovery release', () => {
  it('city guides expose published district paths, stable venue/event links and source credits', async () => {
    fetchRows.mockImplementation(async (_env, table, select, filter) => {
      if (table === 'cities' && select === 'name,slug')
        return filter.includes('country_id=eq.country-id') &&
          filter.includes('id=neq.city-id') &&
          filter.includes('seo_indexable=eq.true') &&
          filter.includes('duplicate_of_id=is.null') &&
          filter.includes('shell_status=not.in.(ghost,merged)') &&
          filter.includes('slug=not.like.tmp-%') &&
          filter.includes('population=gte.50000')
          ? [{ name: 'Hamburg', slug: 'hamburg' }]
          : [{ name: 'Unpublished peer', slug: 'unpublished-peer' }];
      if (table === 'news_articles')
        return filter.includes('seo_indexable=eq.true')
          ? [{ title: 'Published news', slug: 'published-news' }]
          : [{ title: 'Excluded news', slug: 'excluded-news' }];
      if (table === 'cities')
        return select === 'id'
          ? []
          : [
              {
                id: 'city-id',
                name: 'Berlin',
                slug: 'berlin',
                country_id: 'country-id',
                description: 'Specific neighborhood introduction.',
                editorial_hook:
                  'Explore Berlin through its queer neighborhoods, with published venues, local context and upcoming events.',
                description_i18n: { de: 'Ein deutscher Stadtführer.' },
                description_sources: [
                  'https://www.visitberlin.de/en/guide',
                  'javascript:alert(1)',
                  'https://',
                ],
              },
            ];
      if (table === 'countries') return [{ name: 'Germany', slug: 'germany' }];
      const gated =
        filter.includes('seo_indexable=eq.true') && filter.includes('duplicate_of_id=is.null');
      if (table === 'queer_villages')
        return gated && filter.includes('shell_status=not.in.(ghost,merged)')
          ? [{ name: 'District <one>', slug: 'district-one' }]
          : [{ name: 'Unpublished district', slug: 'unpublished' }];
      if (table === 'venues')
        return gated &&
          filter.includes('safety_gated=eq.false') &&
          filter.includes('review_status=neq.archived') &&
          filter.includes('closed_at=is.null')
          ? [{ name: 'Published venue', slug: 'published-venue' }]
          : [{ name: 'Private venue', slug: 'private-venue' }];
      if (table === 'events')
        return gated && filter.includes('status=not.in.(cancelled,unconfirmed)')
          ? [{ title: 'Current event', slug: 'current-event' }]
          : [{ title: 'Cancelled event', slug: 'cancelled-event' }];
      return [];
    });
    const result = await resolveDetailRoute(env, '/city/berlin');
    expect(result?.body).toContain('href="/villages/district-one"');
    expect(result?.body).toContain('District &lt;one&gt;');
    expect(result?.body).toContain('href="/venues/published-venue"');
    expect(result?.body).toContain('href="/events/current-event"');
    expect(result?.body).toContain('href="/country/germany"');
    expect(result?.body).toContain('href="/cities"');
    expect(result?.body).toContain('href="/city/hamburg"');
    expect(result?.body).toContain('href="/news/published-news"');
    expect(result?.body).not.toContain('excluded-news');
    expect(result?.body).not.toContain('href="/villages"');
    const peerQuery = fetchRows.mock.calls.find((c) => c[1] === 'cities' && c[2] === 'name,slug');
    expect(peerQuery?.[4]).toBe(3);
    expect(peerQuery?.[5]).toBe('population.desc,slug.asc');
    expect(result?.body).toContain('https://www.visitberlin.de/en/guide');
    expect(result?.body).not.toMatch(/unpublished|private-venue|cancelled-event|javascript:/);
    expect(result?.meta.description).toContain('Explore Berlin');
    const translated = await resolveDetailRoute(env, '/city/berlin', 'de');
    expect(translated?.meta.description).toBe('Ein deutscher Stadtführer.');
    expect(fetchRows.mock.calls.find((c) => c[1] === 'venues')?.[3]).toContain(',slug.asc');
    expect(fetchRows.mock.calls.find((c) => c[1] === 'events')?.[3]).toContain(',slug.asc');
  });

  it('district pages link only their published venues and canonical parent city', async () => {
    fetchRows.mockImplementation(async (_env, table, _select, filter) =>
      table === 'queer_villages'
        ? [
            {
              id: 'district-id',
              name: 'District',
              slug: 'district',
              seo_indexable: true,
              cities: {
                name: 'Berlin',
                slug: 'berlin',
                seo_indexable: true,
                duplicate_of_id: null,
                shell_status: 'real',
              },
            },
          ]
        : filter.includes('queer_village_id=eq.district-id') &&
            filter.includes('seo_indexable=eq.true') &&
            filter.includes('safety_gated=eq.false') &&
            filter.includes('duplicate_of_id=is.null') &&
            filter.includes('review_status=neq.archived') &&
            filter.includes('closed_at=is.null')
          ? [{ name: 'Venue', slug: 'venue' }]
          : [{ name: 'Wrong district', slug: 'wrong-district' }],
    );
    const result = await resolveDetailRoute(env, '/villages/district');
    expect(result?.body).toContain('href="/venues/venue"');
    expect(result?.body).toContain('href="/city/berlin"');
    expect(result?.body).not.toContain('wrong-district');
    expect(fetchRows.mock.calls.find((c) => c[1] === 'venues')?.[4]).toBe(24);
  });

  it.each([null, 'https://example.org/episode.mp3'])(
    'keeps podcast identity when audio is %s',
    async (audioUrl) => {
      fetchRows.mockImplementation(async (_env, table) =>
        table === 'news_sources'
          ? [{ name: 'Example show', slug: 'example-show' }]
          : [
              {
                title: 'Archived episode',
                slug: 'archived-episode',
                media_type: 'podcast',
                audio_url: audioUrl,
                source_id: 'show-id',
                url: 'https://example.org/archive',
                seo_indexable: true,
              },
            ],
      );
      const result = await resolveDetailRoute(env, '/news/archived-episode');
      expect(result?.jsonLd).toContain('"@type":"PodcastEpisode"');
      expect(result?.jsonLd).not.toContain('"@type":"NewsArticle"');
      expect(result?.jsonLd).toContain('https://queer.guide/news/archived-episode');
      expect(result?.body).toContain('/podcasts/example-show');
      expect(result?.indexable).toBe(true);
      if (audioUrl) {
        expect(result?.jsonLd).toContain('"@type":"AudioObject"');
        expect(result?.body).toContain(`href="${audioUrl}"`);
      } else {
        expect(result?.jsonLd).not.toContain('AudioObject');
        expect(result?.body).not.toContain('Listen to this episode');
        expect(result?.body).toContain('Audio unavailable here.');
        expect(result?.body).toContain('href="https://example.org/archive"');
      }
    },
  );

  it('travel links indexable destinations and neighborhoods using publication gates', async () => {
    fetchRows.mockImplementation(async (_env, table) =>
      table === 'cities'
        ? [{ slug: 'berlin', name: 'Berlin' }]
        : [{ slug: 'castro', name: 'Castro District' }],
    );
    const html = await buildHubLinksHtml(env, '/travel');
    expect(html).toContain('href="/city/berlin"');
    expect(html).toContain('href="/villages/castro"');
    expect(
      fetchRows.mock.calls.every(
        (call) =>
          call[3].includes('seo_indexable=eq.true') &&
          call[3].includes('shell_status=not.in.(ghost,merged)'),
      ),
    ).toBe(true);
  });

  it('all public departments have distinct metadata, category links and gated product discovery', async () => {
    fetchRows.mockResolvedValue([{ slug: 'rainbow-shirt', title: 'Rainbow <shirt>' }]);
    const titles = new Set();
    for (const [path, meta] of Object.entries(MARKETPLACE_DEPARTMENT_META)) {
      expect(resolveMeta(path)).toMatchObject(meta);
      expect(isIndexable(path)).toBe(true);
      expect(isIndexable(`${path}/`)).toBe(true);
      expect(
        buildBodyHtml('/marketplace/categories', resolveMeta('/marketplace/categories')),
      ).toContain(`href="${path}"`);
      expect(await buildHubLinksHtml(env, path)).toContain(
        'href="/marketplace/rainbow-shirt">Rainbow &lt;shirt&gt;</a>',
      );
      const filter = fetchRows.mock.lastCall![3];
      expect(filter).toContain(`department=eq.${path.split('/').pop()}`);
      expect(filter).toContain('content_rating=in.(sfw,suggestive)');
      expect(filter).toContain('duplicate_of_id=is.null');
      expect(filter).toContain('price=not.is.null');
      titles.add(meta.title);
    }
    expect(titles.size).toBe(Object.keys(MARKETPLACE_DEPARTMENT_META).length);
    expect(isIndexable('/marketplace/category/intimacy')).toBe(false);
    expect(isIndexable('/marketplace/category/not-a-department')).toBe(false);
  });

  it('people hub reads the public-profile view which excludes rejected and archived rows', async () => {
    fetchRows.mockResolvedValue([{ slug: 'aaron-copland', name: 'Aaron Copland' }]);
    expect(await buildHubLinksHtml(env, '/personalities')).toContain(
      '/personalities/aaron-copland',
    );
    expect(fetchRows.mock.lastCall![1]).toBe('personality_public_profiles');
    expect(fetchRows.mock.lastCall![3]).toContain('visibility=eq.public');
  });

  it('news crawler text matches bounded visible excerpt and carries source date and language', async () => {
    const content = 'One complete sentence about queer culture.\n\n'.repeat(100);
    fetchRows.mockResolvedValue([
      {
        title: 'Culture report',
        slug: 'culture',
        excerpt: 'Short summary.',
        content,
        publisher_name: 'Example outlet',
        published_at: '2026-11-30T12:00:00Z',
        content_language: 'de',
        url: 'https://example.org/story',
      },
    ]);
    const result = await resolveDetailRoute(env, '/news/culture');
    expect(result!.body).toContain('<time datetime="2026-11-30T12:00:00Z">2026-11-30</time>');
    expect(result!.body).toContain('Excerpt from Example outlet');
    const excerpt = boundArticleBody(
      cleanContent(content, 'Short summary.', 'Culture report'),
    ).text;
    expect(result!.body).toContain(excerpt.split('\n\n')[0]);
    expect(result!.body!.length).toBeLessThan(content.length);
    expect(result!.body).toContain('https://example.org/story');
    expect(result!.jsonLd).toContain('"inLanguage":"de"');
  });

  it('person topic links use resolved public topics, deduplicated and escaped', async () => {
    fetchRows.mockResolvedValue([
      {
        name: 'Test Person',
        slug: 'test',
        bio: 'A musician.',
        canonical_tags: ['music', 'unapproved'],
      },
    ]);
    getGlossaryVocabulary.mockResolvedValue([
      { slug: 'music', surfaceForm: 'Music & arts' },
      { slug: 'music', surfaceForm: 'Music' },
      { slug: 'other', surfaceForm: 'Other' },
    ] as never);
    const result = await resolveDetailRoute(env, '/personalities/test');
    expect(result!.body).toContain('<h2>Related topics</h2>');
    expect(result!.body!.match(/href="\/tags\/music"/g)).toHaveLength(1);
    expect(result!.body).not.toContain('/tags/unapproved');
    expect(result!.body).not.toContain('/tags/other');
  });

  it('drops a personality website the link checker marked dead from sameAs', async () => {
    const run = async (status: string | null) => {
      fetchRows.mockImplementation(async (_env, table) =>
        table === 'personalities'
          ? [{ website_status: status }]
          : [{ name: 'Test Person', slug: 'test', website_url: 'https://example.org/' }],
      );
      return (await resolveDetailRoute(env, '/personalities/test'))!.jsonLd ?? '';
    };
    expect(await run('live')).toContain('https://example.org/');
    expect(await run('dead_link')).not.toContain('https://example.org/');
  });
});

describe('section and product parent discovery', () => {
  it('links every public content section from homepage HTML', () => {
    const html = buildBodyHtml('/', resolveMeta('/'));
    for (const { href } of PUBLIC_CONTENT_LINKS) expect(html).toContain(`href="${href}"`);
  });

  it('links classified product department even when merchant category is generic', async () => {
    fetchRows.mockResolvedValue([
      {
        id: 'p1',
        slug: 'example',
        title: 'Example product',
        category: 'products',
        department: 'underwear',
        price: 20,
        currency: 'USD',
        content_rating: 'sfw',
        images: ['https://example.org/product.jpg'],
      },
    ]);
    const result = await resolveDetailRoute(env, '/marketplace/example');
    expect(result?.body).toContain('href="/marketplace/category/underwear"');
    expect(result?.body).not.toContain('/marketplace/category/products');
    expect(fetchRows.mock.calls[0][2].split(',')).toContain('department');
  });
});

describe('one-time claim links', () => {
  it('are noindex', () => {
    expect(isIndexable('/claim/' + 'a'.repeat(64))).toBe(false);
  });
});
